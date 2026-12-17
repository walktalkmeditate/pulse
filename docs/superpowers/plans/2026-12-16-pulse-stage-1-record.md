# pulse Stage 1 (Record) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `pulse devices` remembers a Polar H10 and `pulse sit` records a real sit (heartbeats, ECG, accelerometer, events) to a `.pulse.json` file behind a quiet Darkroom screen, with bells, crash recovery, and raw packet capture.

**Architecture:** A Cargo workspace with a pure core crate (`crates/pulse-core`, no I/O, no clock) and the `pulse` CLI at the root. The core decodes Bluetooth bytes, defines the session file and journal, and runs the sit as a state machine (`SitEngine`) driven by inputs stamped with a caller-supplied time. The CLI is a thin shell: btleplug moves bytes, crossterm draws and reads keys, files are written by small store modules, and an async driver (`run_sit`) wires them to the engine through channels so the whole flow is testable with a fake strap.

**Tech Stack:** Rust 1.99.1 (edition 2024), serde/serde_json, btleplug 0.13, tokio 1, crossterm 0.29, clap 4, cpal 0.15 (optional `audio` feature), chrono 0.4, toml 1, directories 6, uuid 1, anyhow 1, tempfile 3 (tests).

**Spec:** `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md`

## Global Constraints

- The binary is `pulse`. The root package is `pilgrim-pulse`; its library target is named `pulse`.
- The core package is `pilgrim-pulse-core` with library name `pulse_core`, because `pulse`, `pulse-cli`, and `pulse-core` are taken on crates.io. The directory stays `crates/pulse-core`.
- Edition 2024, `rust-version = "1.99"`, toolchain pinned to 1.99.1 in `rust-toolchain.toml`.
- pulse-core has no I/O, no clock, no environment access, and no Bluetooth. Its only dependencies are `serde` and `serde_json`. It must build for `wasm32-unknown-unknown`.
- Session file: `"format": "pulse-session"`, `"version": 1`, camelCase keys, named `YYYY-MM-DD_HHMM_<practice>.pulse.json`, `<practice>` slugged to lowercase `a-z`, `0-9`, `-`.
- The file holds only what the device sent plus sit metadata. Nothing computed goes in it.
- H10 streams: ECG 130 Hz (µV), accelerometer 50 Hz, ±2 G (mG).
- Data lives under `$XDG_DATA_HOME/pulse`, else `~/.local/share/pulse` on macOS and Linux. Config is `$XDG_CONFIG_HOME/pulse/config.toml`, else `~/.config/pulse/config.toml`.
- No scores, grades, personal bests, or streaks anywhere.
- Nothing on screen interrupts a sit: problems during a sit become log lines and recorded events, never messages.
- Errors carry context and are never silently swallowed.
- American English in code, copy, and docs. No comments that restate what code does.
- Run `cargo fmt --all` before every commit. `cargo clippy --workspace --all-targets -- -D warnings` must pass.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **The strap vanishes mid-sit and never returns.** The timer must still ring the closing bell and save the sit on schedule. Test: Task 6 `the_timer_still_ends_the_sit_when_the_strap_never_comes_back`.
2. **Quitting in the first second, before any heartbeat is recorded.** The sit must still save a valid file with just its events. Test: Task 8 `finalize_handles_a_sit_with_no_heartbeats`.
3. **The H10 is still streaming from a crashed previous run** and answers "already in state" (status 6). That must count as started, not refused. Test: Task 6 `counts_an_already_running_stream_as_available`.
4. **Hostile or unusual practice names** (`../../etc/passwd`, emoji, blank). File names must stay inside the sits folder and never be empty. Tests: Task 4 `slugs_practice_names_for_file_names`, Task 7 `rejects_a_blank_practice`.
5. **A tiny or resized terminal.** Drawing must clamp to the window and never panic or write outside it. Test: Task 10 `placement_survives_tiny_terminals`.

## File Structure

```
pilgrim-pulse/
├── Cargo.toml                         workspace + pilgrim-pulse package (bin `pulse`, lib `pulse`)
├── rust-toolchain.toml                pins 1.99.1
├── .gitignore
├── .github/workflows/ci.yml           fmt, clippy, tests (Linux, macOS), wasm build of the core
├── crates/pulse-core/
│   ├── Cargo.toml                     pilgrim-pulse-core, lib `pulse_core`
│   ├── src/lib.rs                     module list
│   ├── src/error.rs                   DecodeError shared by decoders
│   ├── src/hr.rs                      Heart Rate Measurement (0x2A37) decoding
│   ├── src/pmd.rs                     PMD start commands and control-point responses
│   ├── src/frame.rs                   PMD data frames (ECG, accelerometer)
│   ├── src/session.rs                 session file model, JSON, file names
│   ├── src/journal.rs                 crash-safe journal lines and assembly into a Session
│   ├── src/sit.rs                     SitEngine: the sit as a state machine
│   └── tests/                         one integration test file per module, plus fixtures/
└── src/
    ├── main.rs                        parses args, runs, prints errors
    ├── lib.rs                         module list and `run`
    ├── cli.rs                         clap definitions
    ├── config.rs                      config.toml, state.toml, settings resolution
    ├── paths.rs                       data and config directories
    ├── journal.rs                     journal file writer and reader
    ├── store.rs                       saving session files, finalizing journals
    ├── diagnostics.rs                 --verbose log and --raw-log capture
    ├── device.rs                      DeviceEvent, DeviceInfo, DeviceLink
    ├── beat.rs                        BeatPulse: when the dot glows
    ├── note.rs                        NoteEditor: the one-line note after the bell
    ├── bell.rs                        Bell trait, SilentBell, synthesized bowl
    ├── sit.rs                         run_sit: the async driver around SitEngine
    ├── darkroom.rs                    terminal drawing and TerminalGuard
    ├── keys.rs                        key reader task
    ├── audio.rs                       CpalBell (feature `audio`)
    ├── help.rs                        Bluetooth help messages
    ├── ble.rs                         btleplug transport
    └── commands.rs                    `pulse sit` and `pulse devices`
```

---

### Task 1: Workspace and heart rate decoding

**Files:**
- Create: `Cargo.toml`, `rust-toolchain.toml`, `.gitignore`, `src/main.rs`, `.github/workflows/ci.yml`
- Create: `crates/pulse-core/Cargo.toml`, `crates/pulse-core/src/lib.rs`, `crates/pulse-core/src/error.rs`, `crates/pulse-core/src/hr.rs`
- Test: `crates/pulse-core/tests/hr.rs`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `pulse_core::error::DecodeError` (variants `TooShort { needed: usize, got: usize }`, `OddRrBytes`, `NotAControlResponse { first_byte: u8 }`, `CompressedFrame { measurement: u8 }`, `UnsupportedFrameType { measurement: u8, frame_type: u8 }`, `BadFrameLength { measurement: u8, len: usize, sample_size: usize }`), implementing `Display` and `Error`.
  - `pulse_core::hr::decode(bytes: &[u8]) -> Result<HeartRateMeasurement, DecodeError>`.
  - `pulse_core::hr::HeartRateMeasurement { bpm: u16, contact: Contact, energy_kj: Option<u16>, rr_1024: Vec<u16> }` with `rr_ms(&self) -> Vec<f64>` and `contact_ok(&self) -> bool`.
  - `pulse_core::hr::Contact { NotSupported, Detected, NotDetected }`.

- [ ] **Step 1: Create the workspace scaffold**

**File:** `Cargo.toml`
```toml
[workspace]
members = ["crates/pulse-core"]

[package]
name = "pilgrim-pulse"
version = "0.1.0"
edition = "2024"
rust-version = "1.99"
license = "MIT"
description = "Record a Polar H10 while you meditate and turn each sit into art and insight."
repository = "https://github.com/walktalkmeditate/pilgrim-pulse"

[[bin]]
name = "pulse"
path = "src/main.rs"
```

**File:** `rust-toolchain.toml`
```toml
[toolchain]
channel = "1.99.1"
components = ["rustfmt", "clippy"]
targets = ["wasm32-unknown-unknown"]
```

**File:** `.gitignore`
```
/target
**/*.rs.bk
.DS_Store
.claude/worktrees/
```

**File:** `src/main.rs`
```rust
fn main() {
    println!("pulse {}", env!("CARGO_PKG_VERSION"));
}
```

**File:** `crates/pulse-core/Cargo.toml`
```toml
[package]
name = "pilgrim-pulse-core"
version = "0.1.0"
edition = "2024"
rust-version = "1.99"
license = "MIT"
description = "Pure, I/O-free core of pulse: Polar H10 decoding, the session format, and the sit engine."
repository = "https://github.com/walktalkmeditate/pilgrim-pulse"

[lib]
name = "pulse_core"
path = "src/lib.rs"

[dependencies]
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.
```

- [ ] **Step 2: Write the failing heart rate tests**

The Heart Rate Measurement flags byte: bit 0 means a 16-bit heart rate, bit 1 means skin contact detected, bit 2 means contact sensing is supported, bit 3 means an energy-expended field follows, bit 4 means RR intervals follow (each `u16`, in 1/1024 s).

**File:** `crates/pulse-core/tests/hr.rs`
```rust
use pulse_core::error::DecodeError;
use pulse_core::hr::{Contact, decode};

#[test]
fn decodes_an_8bit_heart_rate_without_extras() {
    let m = decode(&[0x00, 64]).unwrap();
    assert_eq!(m.bpm, 64);
    assert_eq!(m.contact, Contact::NotSupported);
    assert_eq!(m.energy_kj, None);
    assert!(m.rr_1024.is_empty());
}

#[test]
fn decodes_a_16bit_heart_rate() {
    assert_eq!(decode(&[0x01, 0x2C, 0x01]).unwrap().bpm, 300);
}

#[test]
fn reads_contact_detected_when_supported() {
    assert_eq!(decode(&[0x06, 60]).unwrap().contact, Contact::Detected);
}

#[test]
fn reads_contact_lost_when_supported() {
    let m = decode(&[0x04, 60]).unwrap();
    assert_eq!(m.contact, Contact::NotDetected);
    assert!(!m.contact_ok());
}

#[test]
fn decodes_several_rr_intervals_like_the_h10_sends() {
    let m = decode(&[0x16, 59, 0x00, 0x04, 0xC0, 0x03]).unwrap();
    assert_eq!(m.rr_1024, vec![1024, 960]);
    assert_eq!(m.rr_ms(), vec![1000.0, 937.5]);
    assert!(m.contact_ok());
}

#[test]
fn skips_energy_expended_before_rr_intervals() {
    let m = decode(&[0x18, 70, 0x10, 0x00, 0x00, 0x04]).unwrap();
    assert_eq!(m.energy_kj, Some(16));
    assert_eq!(m.rr_1024, vec![1024]);
}

#[test]
fn rejects_an_empty_packet() {
    assert_eq!(
        decode(&[]),
        Err(DecodeError::TooShort { needed: 2, got: 0 })
    );
}

#[test]
fn rejects_a_truncated_16bit_heart_rate() {
    assert_eq!(
        decode(&[0x01, 0x2C]),
        Err(DecodeError::TooShort { needed: 3, got: 2 })
    );
}

#[test]
fn rejects_an_odd_number_of_rr_bytes() {
    assert_eq!(decode(&[0x10, 60, 0x00]), Err(DecodeError::OddRrBytes));
}
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test hr`
Expected: FAIL to compile with "unresolved import `pulse_core::error`" and "unresolved import `pulse_core::hr`".

- [ ] **Step 4: Implement the decoder**

**File:** `crates/pulse-core/src/error.rs`
```rust
use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DecodeError {
    TooShort {
        needed: usize,
        got: usize,
    },
    OddRrBytes,
    NotAControlResponse {
        first_byte: u8,
    },
    CompressedFrame {
        measurement: u8,
    },
    UnsupportedFrameType {
        measurement: u8,
        frame_type: u8,
    },
    BadFrameLength {
        measurement: u8,
        len: usize,
        sample_size: usize,
    },
}

impl fmt::Display for DecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            DecodeError::TooShort { needed, got } => {
                write!(f, "packet too short: needed {needed} bytes, got {got}")
            }
            DecodeError::OddRrBytes => {
                write!(f, "heart rate packet has an odd number of RR bytes")
            }
            DecodeError::NotAControlResponse { first_byte } => write!(
                f,
                "not a PMD control point response (first byte 0x{first_byte:02X}, expected 0xF0)"
            ),
            DecodeError::CompressedFrame { measurement } => write!(
                f,
                "compressed PMD frame for measurement {measurement} is not supported yet"
            ),
            DecodeError::UnsupportedFrameType {
                measurement,
                frame_type,
            } => write!(
                f,
                "unsupported PMD frame type {frame_type} for measurement {measurement}"
            ),
            DecodeError::BadFrameLength {
                measurement,
                len,
                sample_size,
            } => write!(
                f,
                "PMD frame for measurement {measurement} has {len} content bytes, not a non-zero multiple of {sample_size}"
            ),
        }
    }
}

impl std::error::Error for DecodeError {}
```

**File:** `crates/pulse-core/src/hr.rs`
```rust
use crate::error::DecodeError;

const FLAG_HR_U16: u8 = 0x01;
const FLAG_CONTACT_DETECTED: u8 = 0x02;
const FLAG_CONTACT_SUPPORTED: u8 = 0x04;
const FLAG_ENERGY_PRESENT: u8 = 0x08;
const FLAG_RR_PRESENT: u8 = 0x10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Contact {
    NotSupported,
    Detected,
    NotDetected,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeartRateMeasurement {
    pub bpm: u16,
    pub contact: Contact,
    pub energy_kj: Option<u16>,
    pub rr_1024: Vec<u16>,
}

impl HeartRateMeasurement {
    pub fn rr_ms(&self) -> Vec<f64> {
        self.rr_1024
            .iter()
            .map(|&rr| f64::from(rr) * 1000.0 / 1024.0)
            .collect()
    }

    pub fn contact_ok(&self) -> bool {
        self.contact != Contact::NotDetected
    }
}

pub fn decode(bytes: &[u8]) -> Result<HeartRateMeasurement, DecodeError> {
    let flags = *bytes
        .first()
        .ok_or(DecodeError::TooShort { needed: 2, got: 0 })?;
    let mut cursor = 1;

    let bpm = if flags & FLAG_HR_U16 != 0 {
        let value = read_u16(bytes, cursor)?;
        cursor += 2;
        value
    } else {
        let value = *bytes.get(cursor).ok_or(DecodeError::TooShort {
            needed: 2,
            got: bytes.len(),
        })?;
        cursor += 1;
        u16::from(value)
    };

    let contact = match (
        flags & FLAG_CONTACT_SUPPORTED != 0,
        flags & FLAG_CONTACT_DETECTED != 0,
    ) {
        (false, _) => Contact::NotSupported,
        (true, true) => Contact::Detected,
        (true, false) => Contact::NotDetected,
    };

    let energy_kj = if flags & FLAG_ENERGY_PRESENT != 0 {
        let value = read_u16(bytes, cursor)?;
        cursor += 2;
        Some(value)
    } else {
        None
    };

    let mut rr_1024 = Vec::new();
    if flags & FLAG_RR_PRESENT != 0 {
        let rest = &bytes[cursor..];
        if !rest.len().is_multiple_of(2) {
            return Err(DecodeError::OddRrBytes);
        }
        let (pairs, _) = rest.as_chunks::<2>();
        rr_1024 = pairs.iter().map(|&pair| u16::from_le_bytes(pair)).collect();
    }

    Ok(HeartRateMeasurement {
        bpm,
        contact,
        energy_kj,
        rr_1024,
    })
}

fn read_u16(bytes: &[u8], at: usize) -> Result<u16, DecodeError> {
    match bytes.get(at..at + 2) {
        Some(pair) => Ok(u16::from_le_bytes([pair[0], pair[1]])),
        None => Err(DecodeError::TooShort {
            needed: at + 2,
            got: bytes.len(),
        }),
    }
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod error;
pub mod hr;
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test hr`
Expected: PASS, 9 tests.

- [ ] **Step 6: Add CI**

Linux needs D-Bus headers for btleplug and ALSA headers for cpal, which arrive in Tasks 7 and 10. Installing them now keeps the workflow stable.

**File:** `.github/workflows/ci.yml`
```yaml
name: ci

on:
  push:
    branches: [main]
  pull_request:

jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
          components: rustfmt, clippy
      - name: Install Linux Bluetooth and audio headers
        run: sudo apt-get update && sudo apt-get install -y libdbus-1-dev libasound2-dev pkg-config
      - run: cargo fmt --all --check
      - run: cargo clippy --workspace --all-targets -- -D warnings
      - run: cargo test --workspace --locked

  macos:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
      - run: cargo test --workspace --locked

  wasm:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dtolnay/rust-toolchain@master
        with:
          toolchain: 1.99.1
          targets: wasm32-unknown-unknown
      - run: cargo build --locked -p pilgrim-pulse-core --target wasm32-unknown-unknown
```

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: no warnings, wasm build succeeds.

- [ ] **Step 7: Commit**

```bash
git add Cargo.toml Cargo.lock rust-toolchain.toml .gitignore src/main.rs .github crates
git commit -m "Add workspace and heart rate decoding

The core decodes the standard Heart Rate Measurement packet, including
the H10's contact bits and RR intervals, so later stages can trust
beat timing straight from the strap.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: PMD start commands and control-point responses

**Files:**
- Create: `crates/pulse-core/src/pmd.rs`
- Modify: `crates/pulse-core/src/lib.rs`
- Test: `crates/pulse-core/tests/pmd.rs`

**Interfaces:**
- Consumes: `DecodeError` from Task 1.
- Produces:
  - Constants `MEASUREMENT_ECG: u8 = 0`, `MEASUREMENT_ACC: u8 = 2`, `ECG_RATE_HZ: u16 = 130`, `ECG_RESOLUTION_BITS: u16 = 14`, `ACC_RATE_HZ: u16 = 50`, `ACC_RESOLUTION_BITS: u16 = 16`, `ACC_RANGE_G: u16 = 2`.
  - `start_ecg_command() -> Vec<u8>`, `start_acc_command() -> Vec<u8>`.
  - `decode_control_response(bytes: &[u8]) -> Result<ControlResponse, DecodeError>`.
  - `ControlResponse { op_code: u8, measurement: u8, status: u8, more: bool, params: Vec<u8> }` with `is_start(&self) -> bool` and `accepted(&self) -> bool` (status 0 = success, status 6 = already streaming; both count as accepted).

Polar's control point: a start request is `[0x02, measurement, (setting_type, 0x01, value_lo, value_hi)…]` with setting types 0 = sample rate, 1 = resolution, 2 = range. A response is `[0xF0, op_code, measurement, status, more, params…]`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/pmd.rs`
```rust
use pulse_core::error::DecodeError;
use pulse_core::pmd::{
    MEASUREMENT_ACC, MEASUREMENT_ECG, decode_control_response, start_acc_command, start_ecg_command,
};

#[test]
fn the_ecg_start_command_requests_130hz_at_14_bits() {
    assert_eq!(
        start_ecg_command(),
        vec![0x02, 0x00, 0x00, 0x01, 0x82, 0x00, 0x01, 0x01, 0x0E, 0x00]
    );
}

#[test]
fn the_accelerometer_start_command_requests_50hz_16_bits_2g() {
    assert_eq!(
        start_acc_command(),
        vec![
            0x02, 0x02, 0x00, 0x01, 0x32, 0x00, 0x01, 0x01, 0x10, 0x00, 0x02, 0x01, 0x02, 0x00
        ]
    );
}

#[test]
fn decodes_a_successful_start_response() {
    let r = decode_control_response(&[0xF0, 0x02, 0x00, 0x00, 0x00]).unwrap();
    assert!(r.is_start());
    assert_eq!(r.measurement, MEASUREMENT_ECG);
    assert!(r.accepted());
    assert!(!r.more);
}

#[test]
fn treats_already_streaming_as_accepted() {
    let r = decode_control_response(&[0xF0, 0x02, MEASUREMENT_ACC, 0x06, 0x00]).unwrap();
    assert!(r.accepted());
}

#[test]
fn reports_a_refused_start() {
    let r = decode_control_response(&[0xF0, 0x02, MEASUREMENT_ACC, 0x05, 0x00]).unwrap();
    assert!(!r.accepted());
    assert_eq!(r.status, 5);
}

#[test]
fn keeps_response_parameters() {
    let r =
        decode_control_response(&[0xF0, 0x01, 0x00, 0x00, 0x00, 0x00, 0x01, 0x82, 0x00]).unwrap();
    assert!(!r.is_start());
    assert_eq!(r.params, vec![0x00, 0x01, 0x82, 0x00]);
}

#[test]
fn rejects_bytes_that_are_not_a_response() {
    assert_eq!(
        decode_control_response(&[0x0F, 0x02, 0x00, 0x00]),
        Err(DecodeError::NotAControlResponse { first_byte: 0x0F })
    );
}

#[test]
fn rejects_a_short_response() {
    assert_eq!(
        decode_control_response(&[0xF0, 0x02]),
        Err(DecodeError::TooShort { needed: 4, got: 2 })
    );
}
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test pmd`
Expected: FAIL to compile with "unresolved import `pulse_core::pmd`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/pmd.rs`
```rust
use crate::error::DecodeError;

pub const MEASUREMENT_ECG: u8 = 0;
pub const MEASUREMENT_ACC: u8 = 2;

pub const ECG_RATE_HZ: u16 = 130;
pub const ECG_RESOLUTION_BITS: u16 = 14;
pub const ACC_RATE_HZ: u16 = 50;
pub const ACC_RESOLUTION_BITS: u16 = 16;
pub const ACC_RANGE_G: u16 = 2;

const OP_START: u8 = 0x02;
const RESPONSE_CODE: u8 = 0xF0;
const SETTING_SAMPLE_RATE: u8 = 0x00;
const SETTING_RESOLUTION: u8 = 0x01;
const SETTING_RANGE: u8 = 0x02;
const STATUS_SUCCESS: u8 = 0x00;
const STATUS_ALREADY_IN_STATE: u8 = 0x06;

pub fn start_ecg_command() -> Vec<u8> {
    start_command(
        MEASUREMENT_ECG,
        &[
            (SETTING_SAMPLE_RATE, ECG_RATE_HZ),
            (SETTING_RESOLUTION, ECG_RESOLUTION_BITS),
        ],
    )
}

pub fn start_acc_command() -> Vec<u8> {
    start_command(
        MEASUREMENT_ACC,
        &[
            (SETTING_SAMPLE_RATE, ACC_RATE_HZ),
            (SETTING_RESOLUTION, ACC_RESOLUTION_BITS),
            (SETTING_RANGE, ACC_RANGE_G),
        ],
    )
}

fn start_command(measurement: u8, settings: &[(u8, u16)]) -> Vec<u8> {
    let mut bytes = vec![OP_START, measurement];
    for &(setting, value) in settings {
        bytes.push(setting);
        bytes.push(1);
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ControlResponse {
    pub op_code: u8,
    pub measurement: u8,
    pub status: u8,
    pub more: bool,
    pub params: Vec<u8>,
}

impl ControlResponse {
    pub fn is_start(&self) -> bool {
        self.op_code == OP_START
    }

    pub fn accepted(&self) -> bool {
        self.status == STATUS_SUCCESS || self.status == STATUS_ALREADY_IN_STATE
    }
}

pub fn decode_control_response(bytes: &[u8]) -> Result<ControlResponse, DecodeError> {
    if bytes.len() < 4 {
        return Err(DecodeError::TooShort {
            needed: 4,
            got: bytes.len(),
        });
    }
    if bytes[0] != RESPONSE_CODE {
        return Err(DecodeError::NotAControlResponse {
            first_byte: bytes[0],
        });
    }
    Ok(ControlResponse {
        op_code: bytes[1],
        measurement: bytes[2],
        status: bytes[3],
        more: bytes.get(4).is_some_and(|&b| b != 0),
        params: bytes.get(5..).map(<[u8]>::to_vec).unwrap_or_default(),
    })
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod error;
pub mod hr;
pub mod pmd;
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test pmd`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Add PMD start commands and control-point responses

Builds the exact requests that wake the H10's ECG (130 Hz) and
accelerometer (50 Hz, 2 G) streams and reads the strap's answers,
treating 'already streaming' as success after a crashed run.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: PMD data frames

**Files:**
- Create: `crates/pulse-core/src/frame.rs`
- Modify: `crates/pulse-core/src/lib.rs`
- Test: `crates/pulse-core/tests/frame.rs`

**Interfaces:**
- Consumes: `DecodeError` (Task 1), `MEASUREMENT_ECG`, `MEASUREMENT_ACC` (Task 2).
- Produces:
  - `decode_data(bytes: &[u8]) -> Result<DataFrame, DecodeError>`.
  - `DataFrame::Ecg { device_time: u64, samples: Vec<i32> }` (µV), `DataFrame::Acc { device_time: u64, xyz: Vec<i32> }` (mG, interleaved x, y, z), `DataFrame::Other { measurement: u8 }`.

A data frame is: byte 0 measurement type (mask `0x3F`), bytes 1–8 timestamp (u64 LE, ns since 2000-01-01, time of the last sample), byte 9 frame type (mask `0x7F`; bit `0x80` means delta-compressed), then samples. ECG frame type 0 is 3-byte signed samples. Accelerometer frame types 0/1/2 are 1/2/3-byte signed values per axis. Compressed frames return `CompressedFrame` for now; Task 12 confirms what the real H10 sends.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/frame.rs`
```rust
use pulse_core::error::DecodeError;
use pulse_core::frame::{DataFrame, decode_data};

fn header(measurement: u8, device_time: u64, frame_type: u8) -> Vec<u8> {
    let mut bytes = vec![measurement];
    bytes.extend_from_slice(&device_time.to_le_bytes());
    bytes.push(frame_type);
    bytes
}

#[test]
fn decodes_ecg_samples_as_signed_microvolts() {
    let mut b = header(0x00, 599_000_000_000, 0x00);
    b.extend_from_slice(&[0x10, 0x00, 0x00, 0xF0, 0xFF, 0xFF, 0x20, 0x4E, 0x00]);
    assert_eq!(
        decode_data(&b).unwrap(),
        DataFrame::Ecg {
            device_time: 599_000_000_000,
            samples: vec![16, -16, 20000]
        }
    );
}

#[test]
fn decodes_16bit_accelerometer_frames_as_interleaved_xyz() {
    let mut b = header(0x02, 42, 0x01);
    b.extend_from_slice(&[
        0xE8, 0x03, 0x18, 0xFC, 0x00, 0x00, 0x01, 0x00, 0x02, 0x00, 0x03, 0x00,
    ]);
    assert_eq!(
        decode_data(&b).unwrap(),
        DataFrame::Acc {
            device_time: 42,
            xyz: vec![1000, -1000, 0, 1, 2, 3]
        }
    );
}

#[test]
fn decodes_8bit_and_24bit_accelerometer_frames() {
    let mut narrow = header(0x02, 1, 0x00);
    narrow.extend_from_slice(&[0xFF, 0x01, 0x7F]);
    assert_eq!(
        decode_data(&narrow).unwrap(),
        DataFrame::Acc {
            device_time: 1,
            xyz: vec![-1, 1, 127]
        }
    );

    let mut wide = header(0x02, 1, 0x02);
    wide.extend_from_slice(&[0xFF, 0xFF, 0xFF, 0x00, 0x00, 0x01, 0x02, 0x00, 0x00]);
    assert_eq!(
        decode_data(&wide).unwrap(),
        DataFrame::Acc {
            device_time: 1,
            xyz: vec![-1, 65536, 2]
        }
    );
}

#[test]
fn ignores_the_high_bits_of_the_measurement_byte() {
    let mut b = header(0xC0, 7, 0x00);
    b.extend_from_slice(&[0x01, 0x00, 0x00]);
    assert_eq!(
        decode_data(&b).unwrap(),
        DataFrame::Ecg {
            device_time: 7,
            samples: vec![1]
        }
    );
}

#[test]
fn refuses_compressed_frames_for_now() {
    let mut b = header(0x02, 1, 0x81);
    b.extend_from_slice(&[0; 6]);
    assert_eq!(
        decode_data(&b),
        Err(DecodeError::CompressedFrame { measurement: 2 })
    );
}

#[test]
fn rejects_a_partial_ecg_sample() {
    let mut b = header(0x00, 1, 0x00);
    b.extend_from_slice(&[0x01, 0x02]);
    assert_eq!(
        decode_data(&b),
        Err(DecodeError::BadFrameLength {
            measurement: 0,
            len: 2,
            sample_size: 3
        })
    );
}

#[test]
fn rejects_a_partial_xyz_triplet() {
    let mut b = header(0x02, 1, 0x01);
    b.extend_from_slice(&[0x01, 0x00, 0x02, 0x00]);
    assert_eq!(
        decode_data(&b),
        Err(DecodeError::BadFrameLength {
            measurement: 2,
            len: 4,
            sample_size: 6
        })
    );
}

#[test]
fn rejects_an_unknown_ecg_frame_type() {
    let mut b = header(0x00, 1, 0x03);
    b.extend_from_slice(&[0x01, 0x00, 0x00]);
    assert_eq!(
        decode_data(&b),
        Err(DecodeError::UnsupportedFrameType {
            measurement: 0,
            frame_type: 3
        })
    );
}

#[test]
fn passes_other_measurements_through_without_decoding() {
    let mut b = header(0x03, 1, 0x00);
    b.extend_from_slice(&[0, 0]);
    assert_eq!(
        decode_data(&b).unwrap(),
        DataFrame::Other { measurement: 3 }
    );
}

#[test]
fn rejects_a_short_header() {
    assert_eq!(
        decode_data(&[0x00, 1, 2]),
        Err(DecodeError::TooShort { needed: 10, got: 3 })
    );
}
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test frame`
Expected: FAIL to compile with "unresolved import `pulse_core::frame`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/frame.rs`
```rust
use crate::error::DecodeError;
use crate::pmd::{MEASUREMENT_ACC, MEASUREMENT_ECG};

const HEADER_LEN: usize = 10;
const MEASUREMENT_MASK: u8 = 0x3F;
const COMPRESSED_BIT: u8 = 0x80;
const FRAME_TYPE_MASK: u8 = 0x7F;
const ECG_SAMPLE_BYTES: usize = 3;
const ACC_AXES: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DataFrame {
    Ecg { device_time: u64, samples: Vec<i32> },
    Acc { device_time: u64, xyz: Vec<i32> },
    Other { measurement: u8 },
}

pub fn decode_data(bytes: &[u8]) -> Result<DataFrame, DecodeError> {
    if bytes.len() < HEADER_LEN {
        return Err(DecodeError::TooShort {
            needed: HEADER_LEN,
            got: bytes.len(),
        });
    }
    let measurement = bytes[0] & MEASUREMENT_MASK;
    let device_time = u64::from_le_bytes(bytes[1..9].try_into().expect("slice is 8 bytes"));
    let compressed = bytes[9] & COMPRESSED_BIT != 0;
    let frame_type = bytes[9] & FRAME_TYPE_MASK;
    let content = &bytes[HEADER_LEN..];

    match measurement {
        MEASUREMENT_ECG => {
            if compressed {
                return Err(DecodeError::CompressedFrame { measurement });
            }
            if frame_type != 0 {
                return Err(DecodeError::UnsupportedFrameType {
                    measurement,
                    frame_type,
                });
            }
            let samples = split_signed(content, ECG_SAMPLE_BYTES, measurement)?;
            Ok(DataFrame::Ecg {
                device_time,
                samples,
            })
        }
        MEASUREMENT_ACC => {
            if compressed {
                return Err(DecodeError::CompressedFrame { measurement });
            }
            let axis_bytes = match frame_type {
                0 => 1,
                1 => 2,
                2 => 3,
                _ => {
                    return Err(DecodeError::UnsupportedFrameType {
                        measurement,
                        frame_type,
                    });
                }
            };
            check_multiple(content, axis_bytes * ACC_AXES, measurement)?;
            let xyz = split_signed(content, axis_bytes, measurement)?;
            Ok(DataFrame::Acc { device_time, xyz })
        }
        _ => Ok(DataFrame::Other { measurement }),
    }
}

fn check_multiple(content: &[u8], sample_size: usize, measurement: u8) -> Result<(), DecodeError> {
    if content.is_empty() || !content.len().is_multiple_of(sample_size) {
        return Err(DecodeError::BadFrameLength {
            measurement,
            len: content.len(),
            sample_size,
        });
    }
    Ok(())
}

fn split_signed(content: &[u8], width: usize, measurement: u8) -> Result<Vec<i32>, DecodeError> {
    check_multiple(content, width, measurement)?;
    Ok(content.chunks_exact(width).map(signed_le).collect())
}

fn signed_le(bytes: &[u8]) -> i32 {
    let mut raw: u32 = 0;
    for (i, &b) in bytes.iter().enumerate() {
        raw |= u32::from(b) << (8 * i);
    }
    let shift = 32 - 8 * bytes.len() as u32;
    ((raw << shift) as i32) >> shift
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod error;
pub mod frame;
pub mod hr;
pub mod pmd;
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test frame`
Expected: PASS, 10 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Decode PMD ECG and accelerometer frames

Reads the H10's raw ECG (µV) and accelerometer (mG) frames with their
device timestamps. Compressed frames are refused loudly until real
captures show whether the H10 sends them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The session file

**Files:**
- Create: `crates/pulse-core/src/session.rs`
- Modify: `crates/pulse-core/Cargo.toml`, `crates/pulse-core/src/lib.rs`
- Test: `crates/pulse-core/tests/session.rs`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces (all in `pulse_core::session`, all `Serialize + Deserialize`, camelCase):
  - Constants `FORMAT = "pulse-session"`, `VERSION: u32 = 1`, `ECG_UNIT = "uV"`, `ACC_UNIT = "mG"`.
  - `Session { format, version, id, started_at, ended_at, practice, note: Option<String>, scene, recorded_by, device: Device, streams: Streams, events: Vec<Event> }` with `to_json(&self) -> Result<Vec<u8>, SessionError>` and `from_json(bytes: &[u8]) -> Result<Session, SessionError>`.
  - `Device { model: String, id: String, firmware: Option<String> }` with `Device::from_advertised_name(name: &str, firmware: Option<String>) -> Device`.
  - `Streams { heart_rate: Vec<HeartRateSample>, ecg: Option<EcgStream>, accelerometer: Option<AccStream> }`.
  - `HeartRateSample { at: f64, bpm: u16, rr_ms: Vec<f64>, contact: Option<bool> }`.
  - `EcgStream { rate_hz: u32, unit: String, frames: Vec<EcgFrame> }`, `EcgFrame { device_time: u64, at: f64, samples: Vec<i32> }`.
  - `AccStream { rate_hz: u32, range_g: u32, unit: String, frames: Vec<AccFrame> }`, `AccFrame { device_time: u64, at: f64, xyz: Vec<i32> }`.
  - `Event { at: f64, kind: EventKind }` (serialized as `{"at":…, "type":"…"}`), `EventKind { Bell, ClosingBell, Disconnected, Reconnected, ContactLost, ContactRestored, EndedEarly }` (kebab-case).
  - `SessionError { NotASession, UnsupportedVersion { found: u32, supported: u32 }, Json(serde_json::Error), BadStartTime(String) }`.
  - `practice_slug(practice: &str) -> String`, `file_name(started_at: &str, practice: &str) -> Result<String, SessionError>`.

- [ ] **Step 1: Add serde to the core**

**File:** `crates/pulse-core/Cargo.toml`
```toml
[package]
name = "pilgrim-pulse-core"
version = "0.1.0"
edition = "2024"
rust-version = "1.99"
license = "MIT"
description = "Pure, I/O-free core of pulse: Polar H10 decoding, the session format, and the sit engine."
repository = "https://github.com/walktalkmeditate/pilgrim-pulse"

[lib]
name = "pulse_core"
path = "src/lib.rs"

[dependencies]
serde = { version = "1", features = ["derive"] }
serde_json = "1"
```

- [ ] **Step 2: Write the failing tests**

**File:** `crates/pulse-core/tests/session.rs`
```rust
use pulse_core::session::{
    ACC_UNIT, AccFrame, AccStream, Device, ECG_UNIT, EcgFrame, EcgStream, Event, EventKind, FORMAT,
    HeartRateSample, Session, SessionError, Streams, VERSION, file_name, practice_slug,
};

fn sample_session() -> Session {
    Session {
        format: FORMAT.to_string(),
        version: VERSION,
        id: "0f3c".into(),
        started_at: "2026-12-16T07:30:00-08:00".into(),
        ended_at: "2026-12-16T07:50:12-08:00".into(),
        practice: "metta".into(),
        note: Some("restless first ten minutes".into()),
        scene: "darkroom".into(),
        recorded_by: "pulse 0.1.0 (cli)".into(),
        device: Device {
            model: "Polar H10".into(),
            id: "A1B2C3D4".into(),
            firmware: Some("3.1.1".into()),
        },
        streams: Streams {
            heart_rate: vec![HeartRateSample {
                at: 0.98,
                bpm: 64,
                rr_ms: vec![937.5],
                contact: Some(true),
            }],
            ecg: Some(EcgStream {
                rate_hz: 130,
                unit: ECG_UNIT.into(),
                frames: vec![EcgFrame {
                    device_time: 599_000_000_000,
                    at: 1.0,
                    samples: vec![16, -16],
                }],
            }),
            accelerometer: Some(AccStream {
                rate_hz: 50,
                range_g: 2,
                unit: ACC_UNIT.into(),
                frames: vec![AccFrame {
                    device_time: 599_000_000_100,
                    at: 1.1,
                    xyz: vec![1, 2, 3],
                }],
            }),
        },
        events: vec![
            Event {
                at: 0.0,
                kind: EventKind::Bell,
            },
            Event {
                at: 1212.0,
                kind: EventKind::ClosingBell,
            },
        ],
    }
}

fn as_value(session: &Session) -> serde_json::Value {
    serde_json::from_slice(&session.to_json().unwrap()).unwrap()
}

#[test]
fn round_trips_through_json() {
    let session = sample_session();
    assert_eq!(
        Session::from_json(&session.to_json().unwrap()).unwrap(),
        session
    );
}

#[test]
fn uses_the_camel_case_keys_from_the_spec() {
    let v = as_value(&sample_session());
    assert_eq!(v["format"], "pulse-session");
    assert_eq!(v["startedAt"], "2026-12-16T07:30:00-08:00");
    assert_eq!(v["recordedBy"], "pulse 0.1.0 (cli)");
    assert_eq!(v["streams"]["heartRate"][0]["rrMs"][0], 937.5);
    assert_eq!(v["streams"]["ecg"]["rateHz"], 130);
    assert_eq!(
        v["streams"]["ecg"]["frames"][0]["deviceTime"],
        599_000_000_000u64
    );
    assert_eq!(v["streams"]["accelerometer"]["rangeG"], 2);
    assert_eq!(v["events"][1]["type"], "closing-bell");
}

#[test]
fn a_heartbeat_only_session_omits_the_sensor_streams() {
    let mut session = sample_session();
    session.streams.ecg = None;
    session.streams.accelerometer = None;
    let v = as_value(&session);
    assert!(v["streams"].get("ecg").is_none());
    assert!(v["streams"].get("accelerometer").is_none());
    assert_eq!(
        Session::from_json(&session.to_json().unwrap()).unwrap(),
        session
    );
}

#[test]
fn refuses_sessions_from_a_newer_pulse() {
    let mut v = as_value(&sample_session());
    v["version"] = serde_json::json!(2);
    let err = Session::from_json(&serde_json::to_vec(&v).unwrap()).unwrap_err();
    assert!(matches!(
        err,
        SessionError::UnsupportedVersion {
            found: 2,
            supported: 1
        }
    ));
    assert_eq!(err.to_string(), "made by a newer pulse; update to open it");
}

#[test]
fn refuses_json_that_is_not_a_session() {
    assert!(matches!(
        Session::from_json(br#"{"hello":1}"#),
        Err(SessionError::NotASession)
    ));
}

#[test]
fn reports_malformed_json() {
    assert!(matches!(
        Session::from_json(b"{not json"),
        Err(SessionError::Json(_))
    ));
}

#[test]
fn slugs_practice_names_for_file_names() {
    assert_eq!(practice_slug("Body Scan"), "body-scan");
    assert_eq!(practice_slug("  metta!! "), "metta");
    assert_eq!(practice_slug("open_awareness"), "open-awareness");
    assert_eq!(practice_slug("../../etc/passwd"), "etc-passwd");
    assert_eq!(practice_slug("瞑想"), "sit");
    assert_eq!(practice_slug(""), "sit");
}

#[test]
fn builds_file_names_from_the_local_start_time() {
    assert_eq!(
        file_name("2026-12-16T07:30:00-08:00", "Body Scan").unwrap(),
        "2026-12-16_0730_body-scan.pulse.json"
    );
}

#[test]
fn rejects_a_malformed_start_time() {
    assert!(matches!(
        file_name("yesterday", "metta"),
        Err(SessionError::BadStartTime(_))
    ));
}

#[test]
fn splits_polar_names_into_model_and_id() {
    assert_eq!(
        Device::from_advertised_name("Polar H10 A1B2C3D4", None),
        Device {
            model: "Polar H10".into(),
            id: "A1B2C3D4".into(),
            firmware: None
        }
    );
    assert_eq!(
        Device::from_advertised_name("TICKR 1234", None),
        Device {
            model: "TICKR 1234".into(),
            id: String::new(),
            firmware: None
        }
    );
}
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test session`
Expected: FAIL to compile with "unresolved import `pulse_core::session`".

- [ ] **Step 4: Implement**

**File:** `crates/pulse-core/src/session.rs`
```rust
use std::fmt;

use serde::{Deserialize, Serialize};

pub const FORMAT: &str = "pulse-session";
pub const VERSION: u32 = 1;
pub const ECG_UNIT: &str = "uV";
pub const ACC_UNIT: &str = "mG";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub format: String,
    pub version: u32,
    pub id: String,
    pub started_at: String,
    pub ended_at: String,
    pub practice: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub scene: String,
    pub recorded_by: String,
    pub device: Device,
    pub streams: Streams,
    pub events: Vec<Event>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub model: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub firmware: Option<String>,
}

impl Device {
    pub fn from_advertised_name(name: &str, firmware: Option<String>) -> Device {
        let trimmed = name.trim();
        match trimmed.rsplit_once(' ') {
            Some((model, id)) if id.len() == 8 && id.chars().all(|c| c.is_ascii_hexdigit()) => {
                Device {
                    model: model.to_string(),
                    id: id.to_string(),
                    firmware,
                }
            }
            _ => Device {
                model: trimmed.to_string(),
                id: String::new(),
                firmware,
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Streams {
    pub heart_rate: Vec<HeartRateSample>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ecg: Option<EcgStream>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accelerometer: Option<AccStream>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeartRateSample {
    pub at: f64,
    pub bpm: u16,
    pub rr_ms: Vec<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contact: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcgStream {
    pub rate_hz: u32,
    pub unit: String,
    pub frames: Vec<EcgFrame>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcgFrame {
    pub device_time: u64,
    pub at: f64,
    pub samples: Vec<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccStream {
    pub rate_hz: u32,
    pub range_g: u32,
    pub unit: String,
    pub frames: Vec<AccFrame>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccFrame {
    pub device_time: u64,
    pub at: f64,
    pub xyz: Vec<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Event {
    pub at: f64,
    #[serde(rename = "type")]
    pub kind: EventKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EventKind {
    Bell,
    ClosingBell,
    Disconnected,
    Reconnected,
    ContactLost,
    ContactRestored,
    EndedEarly,
}

#[derive(Debug)]
pub enum SessionError {
    NotASession,
    UnsupportedVersion { found: u32, supported: u32 },
    Json(serde_json::Error),
    BadStartTime(String),
}

impl fmt::Display for SessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SessionError::NotASession => write!(f, "not a pulse session file"),
            SessionError::UnsupportedVersion { found, supported } if found > supported => {
                write!(f, "made by a newer pulse; update to open it")
            }
            SessionError::UnsupportedVersion { found, .. } => {
                write!(f, "unsupported session version {found}")
            }
            SessionError::Json(err) => write!(f, "couldn't read the session: {err}"),
            SessionError::BadStartTime(value) => {
                write!(f, "start time {value:?} is not an RFC 3339 timestamp")
            }
        }
    }
}

impl std::error::Error for SessionError {}

#[derive(Deserialize)]
struct Probe {
    format: Option<String>,
    version: Option<u32>,
}

impl Session {
    pub fn to_json(&self) -> Result<Vec<u8>, SessionError> {
        serde_json::to_vec(self).map_err(SessionError::Json)
    }

    pub fn from_json(bytes: &[u8]) -> Result<Session, SessionError> {
        let probe: Probe = serde_json::from_slice(bytes).map_err(SessionError::Json)?;
        if probe.format.as_deref() != Some(FORMAT) {
            return Err(SessionError::NotASession);
        }
        let version = probe.version.ok_or(SessionError::NotASession)?;
        if version == 0 || version > VERSION {
            return Err(SessionError::UnsupportedVersion {
                found: version,
                supported: VERSION,
            });
        }
        serde_json::from_slice(bytes).map_err(SessionError::Json)
    }
}

pub fn practice_slug(practice: &str) -> String {
    let mut slug = String::new();
    for c in practice.trim().chars().flat_map(char::to_lowercase) {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            slug.push(c);
        } else if !slug.is_empty() && !slug.ends_with('-') {
            slug.push('-');
        }
    }
    while slug.ends_with('-') {
        slug.pop();
    }
    if slug.is_empty() {
        "sit".to_string()
    } else {
        slug
    }
}

pub fn file_name(started_at: &str, practice: &str) -> Result<String, SessionError> {
    let b = started_at.as_bytes();
    let well_formed = b.len() >= 16
        && b[4] == b'-'
        && b[7] == b'-'
        && b[10] == b'T'
        && b[13] == b':'
        && [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15]
            .iter()
            .all(|&i| b[i].is_ascii_digit());
    if !well_formed {
        return Err(SessionError::BadStartTime(started_at.to_string()));
    }
    Ok(format!(
        "{}_{}{}_{}.pulse.json",
        &started_at[0..10],
        &started_at[11..13],
        &started_at[14..16],
        practice_slug(practice)
    ))
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod error;
pub mod frame;
pub mod hr;
pub mod pmd;
pub mod session;
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test session && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: PASS, 10 tests; wasm build succeeds.

- [ ] **Step 6: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add Cargo.lock crates/pulse-core
git commit -m "Define the session file format

One plain JSON file per sit, holding only what the strap sent plus sit
metadata, versioned so files from a newer pulse are refused with a
clear message, and named from a slug that can't escape the folder.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: The journal

**Files:**
- Create: `crates/pulse-core/src/journal.rs`
- Modify: `crates/pulse-core/src/lib.rs`
- Test: `crates/pulse-core/tests/journal.rs`

**Interfaces:**
- Consumes: session types (Task 4), `ECG_RATE_HZ`, `ACC_RATE_HZ`, `ACC_RANGE_G` (Task 2).
- Produces (in `pulse_core::journal`):
  - `Header { id, started_at, practice, scene, recorded_by, device: Device, ecg: bool, accelerometer: bool }` (camelCase JSON).
  - `Entry { HeartRate(HeartRateSample), Ecg(EcgFrame), Acc(AccFrame), Event(Event) }`, serialized with a `"kind"` tag (`heartRate`, `ecg`, `acc`, `event`), with `at(&self) -> f64`.
  - `last_at(entries: &[Entry]) -> f64`.
  - `assemble(header: Header, entries: Vec<Entry>, ended_at: String, note: Option<String>) -> Session` (trims the note; blank becomes `None`).
  - `parse_journal(text: &str) -> Result<(Header, Vec<Entry>), JournalError>`; ignores an unterminated final line left by a crash.
  - `JournalError { Empty, BadHeader(serde_json::Error), BadEntry { line: usize, source: serde_json::Error } }` with `Display` and `Error`.

A journal is JSON Lines: the header on line 1, one entry per line after it, every line ending in `\n`.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/journal.rs`
```rust
use pulse_core::journal::{Entry, Header, JournalError, assemble, last_at, parse_journal};
use pulse_core::session::{
    AccFrame, Device, EcgFrame, Event, EventKind, FORMAT, HeartRateSample, VERSION,
};

fn header(ecg: bool, accelerometer: bool) -> Header {
    Header {
        id: "sit-1".into(),
        started_at: "2026-12-16T07:30:00-08:00".into(),
        practice: "metta".into(),
        scene: "darkroom".into(),
        recorded_by: "pulse 0.1.0 (cli)".into(),
        device: Device::from_advertised_name("Polar H10 A1B2C3D4", None),
        ecg,
        accelerometer,
    }
}

fn beat(at: f64) -> Entry {
    Entry::HeartRate(HeartRateSample {
        at,
        bpm: 60,
        rr_ms: vec![1000.0],
        contact: Some(true),
    })
}

fn ecg(at: f64) -> Entry {
    Entry::Ecg(EcgFrame {
        device_time: 1,
        at,
        samples: vec![1, 2],
    })
}

fn acc(at: f64) -> Entry {
    Entry::Acc(AccFrame {
        device_time: 2,
        at,
        xyz: vec![1, 2, 3],
    })
}

fn event(at: f64, kind: EventKind) -> Entry {
    Entry::Event(Event { at, kind })
}

fn journal_text(header: &Header, entries: &[Entry]) -> String {
    let mut text = serde_json::to_string(header).unwrap() + "\n";
    for entry in entries {
        text += &(serde_json::to_string(entry).unwrap() + "\n");
    }
    text
}

#[test]
fn entries_carry_a_kind_tag() {
    assert_eq!(
        serde_json::to_value(beat(1.5)).unwrap(),
        serde_json::json!({"kind": "heartRate", "at": 1.5, "bpm": 60, "rrMs": [1000.0], "contact": true})
    );
    assert_eq!(
        serde_json::to_value(event(0.0, EventKind::Bell)).unwrap(),
        serde_json::json!({"kind": "event", "at": 0.0, "type": "bell"})
    );
}

#[test]
fn assemble_routes_entries_into_streams_in_order() {
    let session = assemble(
        header(true, true),
        vec![
            event(0.0, EventKind::Bell),
            beat(1.0),
            ecg(1.1),
            acc(1.2),
            beat(2.0),
        ],
        "2026-12-16T07:50:00-08:00".into(),
        None,
    );
    assert_eq!(session.format, FORMAT);
    assert_eq!(session.version, VERSION);
    assert_eq!(session.ended_at, "2026-12-16T07:50:00-08:00");
    assert_eq!(session.streams.heart_rate.len(), 2);
    assert_eq!(session.streams.heart_rate[1].at, 2.0);
    let ecg_stream = session.streams.ecg.unwrap();
    assert_eq!(
        (
            ecg_stream.rate_hz,
            ecg_stream.unit.as_str(),
            ecg_stream.frames.len()
        ),
        (130, "uV", 1)
    );
    let acc_stream = session.streams.accelerometer.unwrap();
    assert_eq!(
        (
            acc_stream.rate_hz,
            acc_stream.range_g,
            acc_stream.frames.len()
        ),
        (50, 2, 1)
    );
    assert_eq!(session.events.len(), 1);
}

#[test]
fn assemble_leaves_out_streams_that_never_started() {
    let session = assemble(
        header(false, false),
        vec![beat(1.0), ecg(1.1), acc(1.2)],
        "end".into(),
        None,
    );
    assert!(session.streams.ecg.is_none());
    assert!(session.streams.accelerometer.is_none());
    assert_eq!(session.streams.heart_rate.len(), 1);
}

#[test]
fn assemble_trims_the_note_and_drops_a_blank_one() {
    let kept = assemble(
        header(false, false),
        vec![],
        "end".into(),
        Some("  calm \n".into()),
    );
    assert_eq!(kept.note.as_deref(), Some("calm"));
    let blank = assemble(
        header(false, false),
        vec![],
        "end".into(),
        Some("   ".into()),
    );
    assert_eq!(blank.note, None);
}

#[test]
fn last_at_is_the_latest_entry_time() {
    assert_eq!(
        last_at(&[beat(1.0), event(9.5, EventKind::EndedEarly), beat(3.0)]),
        9.5
    );
    assert_eq!(last_at(&[]), 0.0);
}

#[test]
fn parses_a_journal_back_into_header_and_entries() {
    let entries = vec![event(0.0, EventKind::Bell), beat(1.0), ecg(1.1)];
    let (parsed_header, parsed_entries) =
        parse_journal(&journal_text(&header(true, false), &entries)).unwrap();
    assert_eq!(parsed_header, header(true, false));
    assert_eq!(parsed_entries, entries);
}

#[test]
fn ignores_a_last_line_cut_off_by_a_crash() {
    let text =
        journal_text(&header(false, false), &[beat(1.0)]) + r#"{"kind":"heartRate","at":2.0,"bp"#;
    let (_, entries) = parse_journal(&text).unwrap();
    assert_eq!(entries, vec![beat(1.0)]);
}

#[test]
fn reports_a_corrupt_line_in_the_middle_with_its_number() {
    let text = journal_text(&header(false, false), &[beat(1.0)])
        + "garbage\n"
        + &serde_json::to_string(&beat(2.0)).unwrap()
        + "\n";
    match parse_journal(&text) {
        Err(JournalError::BadEntry { line, .. }) => assert_eq!(line, 3),
        other => panic!("expected BadEntry, got {other:?}"),
    }
}

#[test]
fn an_empty_journal_is_an_error() {
    assert!(matches!(parse_journal(""), Err(JournalError::Empty)));
}
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test journal`
Expected: FAIL to compile with "unresolved import `pulse_core::journal`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/journal.rs`
```rust
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::pmd::{ACC_RANGE_G, ACC_RATE_HZ, ECG_RATE_HZ};
use crate::session::{
    ACC_UNIT, AccFrame, AccStream, Device, ECG_UNIT, EcgFrame, EcgStream, Event, FORMAT,
    HeartRateSample, Session, Streams, VERSION,
};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Header {
    pub id: String,
    pub started_at: String,
    pub practice: String,
    pub scene: String,
    pub recorded_by: String,
    pub device: Device,
    pub ecg: bool,
    pub accelerometer: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Entry {
    HeartRate(HeartRateSample),
    Ecg(EcgFrame),
    Acc(AccFrame),
    Event(Event),
}

impl Entry {
    pub fn at(&self) -> f64 {
        match self {
            Entry::HeartRate(sample) => sample.at,
            Entry::Ecg(frame) => frame.at,
            Entry::Acc(frame) => frame.at,
            Entry::Event(event) => event.at,
        }
    }
}

pub fn last_at(entries: &[Entry]) -> f64 {
    entries.iter().map(Entry::at).fold(0.0, f64::max)
}

pub fn assemble(
    header: Header,
    entries: Vec<Entry>,
    ended_at: String,
    note: Option<String>,
) -> Session {
    let mut streams = Streams {
        heart_rate: Vec::new(),
        ecg: header.ecg.then(|| EcgStream {
            rate_hz: u32::from(ECG_RATE_HZ),
            unit: ECG_UNIT.to_string(),
            frames: Vec::new(),
        }),
        accelerometer: header.accelerometer.then(|| AccStream {
            rate_hz: u32::from(ACC_RATE_HZ),
            range_g: u32::from(ACC_RANGE_G),
            unit: ACC_UNIT.to_string(),
            frames: Vec::new(),
        }),
    };
    let mut events = Vec::new();
    for entry in entries {
        match entry {
            Entry::HeartRate(sample) => streams.heart_rate.push(sample),
            Entry::Ecg(frame) => {
                if let Some(ecg) = streams.ecg.as_mut() {
                    ecg.frames.push(frame);
                }
            }
            Entry::Acc(frame) => {
                if let Some(acc) = streams.accelerometer.as_mut() {
                    acc.frames.push(frame);
                }
            }
            Entry::Event(event) => events.push(event),
        }
    }
    Session {
        format: FORMAT.to_string(),
        version: VERSION,
        id: header.id,
        started_at: header.started_at,
        ended_at,
        practice: header.practice,
        note: note.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()),
        scene: header.scene,
        recorded_by: header.recorded_by,
        device: header.device,
        streams,
        events,
    }
}

#[derive(Debug)]
pub enum JournalError {
    Empty,
    BadHeader(serde_json::Error),
    BadEntry {
        line: usize,
        source: serde_json::Error,
    },
}

impl fmt::Display for JournalError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            JournalError::Empty => write!(f, "the journal is empty"),
            JournalError::BadHeader(err) => write!(f, "the journal header is unreadable: {err}"),
            JournalError::BadEntry { line, source } => {
                write!(f, "journal line {line} is unreadable: {source}")
            }
        }
    }
}

impl std::error::Error for JournalError {}

pub fn parse_journal(text: &str) -> Result<(Header, Vec<Entry>), JournalError> {
    let mut lines = text.lines();
    let header_line = lines
        .next()
        .filter(|line| !line.trim().is_empty())
        .ok_or(JournalError::Empty)?;
    let header = serde_json::from_str(header_line).map_err(JournalError::BadHeader)?;
    let body: Vec<&str> = lines.filter(|line| !line.trim().is_empty()).collect();
    let cut_off_by_crash = !text.ends_with('\n');
    let mut entries = Vec::with_capacity(body.len());
    for (i, line) in body.iter().enumerate() {
        match serde_json::from_str(line) {
            Ok(entry) => entries.push(entry),
            Err(_) if cut_off_by_crash && i + 1 == body.len() => break,
            Err(source) => {
                return Err(JournalError::BadEntry {
                    line: i + 2,
                    source,
                });
            }
        }
    }
    Ok((header, entries))
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod error;
pub mod frame;
pub mod hr;
pub mod journal;
pub mod pmd;
pub mod session;
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core --test journal`
Expected: PASS, 9 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Add the crash-safe journal

A sit is written line by line as it happens and assembled into a
session at the end, so a crash loses at most the line being written.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The sit engine

**Files:**
- Create: `crates/pulse-core/src/sit.rs`
- Modify: `crates/pulse-core/src/lib.rs`
- Test: `crates/pulse-core/tests/sit.rs`

**Interfaces:**
- Consumes: `hr::decode`, `Contact` (Task 1); `start_ecg_command`, `start_acc_command`, `decode_control_response`, `MEASUREMENT_*` (Task 2); `decode_data`, `DataFrame` (Task 3); session types (Task 4); `Entry` (Task 5).
- Produces (in `pulse_core::sit`):
  - `SitConfig { minutes: Option<u32>, has_pmd: bool }`.
  - `Input { HeartRate(Vec<u8>), PmdControl(Vec<u8>), PmdData(Vec<u8>), Disconnected, Reconnected, Enter, Quit, Tick }`.
  - `StreamSet { ecg: bool, acc: bool }` with consts `BOTH`, `NONE`.
  - `Phase { Listening { contact_hint: bool }, StartingStreams, StreamsUnavailable { available: StreamSet }, Arrival { streams: StreamSet }, Sitting { started: f64, streams: StreamSet }, Done }`.
  - `Action { SendPmd(Vec<u8>), Begin { streams: StreamSet }, Record(Entry), Beats(Vec<f64>), OpeningBell, ClosingBell, Finished { ended_early: bool }, Quit, Log(String) }`.
  - `SitEngine::new(SitConfig) -> SitEngine`, `handle(&mut self, now: f64, input: Input) -> Vec<Action>`, `phase(&self) -> Phase`, `elapsed(&self, now: f64) -> Option<f64>`.
  - Consts `GOOD_PACKETS_TO_START = 3`, `CONTACT_HINT_AFTER_SECS = 15.0`, `STREAM_START_TIMEOUT_SECS = 5.0`.

`now` is seconds since the engine was created, from a monotonic clock the caller owns. Rules:
- The sit can't start until 3 heart rate packets in a row have skin contact and RR intervals. A packet without contact resets the count. After 15 s without a good signal, `Listening { contact_hint: true }`.
- With PMD, send the ECG start first and the accelerometer start only after ECG answers (the H10 handles one control-point request at a time). Status 0 or 6 counts as started. No answer within 5 s counts as refused.
- Anything less than both streams goes to `StreamsUnavailable`; Enter acknowledges and moves to `Arrival` with what's available.
- Enter at `Arrival` begins: `Begin`, `OpeningBell`, and a `bell` event at 0. Nothing is recorded before that.
- While sitting, every `at` is `now - started`. Contact changes become `contact-lost` / `contact-restored` events. Disconnects and reconnects are events; after reconnecting, the streams are restarted (ECG, then accelerometer after ECG answers).
- With `minutes`, the first tick at or past `minutes * 60` rings the closing bell, records `closing-bell`, and finishes. Quit while sitting records `ended-early` and finishes; quit earlier just quits.

- [ ] **Step 1: Write the failing tests**

**File:** `crates/pulse-core/tests/sit.rs`
```rust
use pulse_core::journal::Entry;
use pulse_core::pmd::{start_acc_command, start_ecg_command};
use pulse_core::session::{AccFrame, EcgFrame, Event, EventKind, HeartRateSample};
use pulse_core::sit::{Action, Input, Phase, SitConfig, SitEngine, StreamSet};

fn hr_packet(rr_1024: u16) -> Vec<u8> {
    let [lo, hi] = rr_1024.to_le_bytes();
    vec![0x16, 60, lo, hi]
}

fn no_contact_packet() -> Vec<u8> {
    vec![0x14, 60, 0x00, 0x04]
}

fn start_response(measurement: u8, status: u8) -> Vec<u8> {
    vec![0xF0, 0x02, measurement, status, 0x00]
}

fn pmd_frame(measurement: u8, device_time: u64, frame_type: u8, content: &[u8]) -> Vec<u8> {
    let mut bytes = vec![measurement];
    bytes.extend_from_slice(&device_time.to_le_bytes());
    bytes.push(frame_type);
    bytes.extend_from_slice(content);
    bytes
}

fn engine(minutes: Option<u32>, has_pmd: bool) -> SitEngine {
    SitEngine::new(SitConfig { minutes, has_pmd })
}

fn pass_signal_gate(engine: &mut SitEngine) -> Vec<Action> {
    let mut last = Vec::new();
    for second in 1..=3 {
        last = engine.handle(f64::from(second), Input::HeartRate(hr_packet(1024)));
    }
    last
}

fn arrive(engine: &mut SitEngine) {
    pass_signal_gate(engine);
    engine.handle(3.1, Input::PmdControl(start_response(0, 0)));
    engine.handle(3.2, Input::PmdControl(start_response(2, 0)));
}

fn sitting(minutes: Option<u32>) -> SitEngine {
    let mut e = engine(minutes, true);
    arrive(&mut e);
    e.handle(10.0, Input::Enter);
    e
}

fn records(actions: &[Action]) -> Vec<Entry> {
    actions
        .iter()
        .filter_map(|action| match action {
            Action::Record(entry) => Some(entry.clone()),
            _ => None,
        })
        .collect()
}

fn event(at: f64, kind: EventKind) -> Entry {
    Entry::Event(Event { at, kind })
}

#[test]
fn waits_for_three_good_packets_before_starting_streams() {
    let mut e = engine(None, true);
    e.handle(1.0, Input::HeartRate(hr_packet(1024)));
    e.handle(2.0, Input::HeartRate(hr_packet(1024)));
    assert_eq!(
        e.phase(),
        Phase::Listening {
            contact_hint: false
        }
    );
    let actions = e.handle(3.0, Input::HeartRate(hr_packet(1024)));
    assert!(actions.contains(&Action::SendPmd(start_ecg_command())));
    assert!(!actions.contains(&Action::SendPmd(start_acc_command())));
    assert_eq!(e.phase(), Phase::StartingStreams);
}

#[test]
fn a_packet_without_contact_resets_the_signal_gate() {
    let mut e = engine(None, true);
    let packets = [
        hr_packet(1024),
        hr_packet(1024),
        no_contact_packet(),
        hr_packet(1024),
        hr_packet(1024),
    ];
    for (i, packet) in packets.into_iter().enumerate() {
        e.handle(i as f64, Input::HeartRate(packet));
    }
    assert_eq!(
        e.phase(),
        Phase::Listening {
            contact_hint: false
        }
    );
}

#[test]
fn shows_a_contact_hint_after_fifteen_seconds_without_signal() {
    let mut e = engine(None, true);
    e.handle(14.9, Input::Tick);
    assert_eq!(
        e.phase(),
        Phase::Listening {
            contact_hint: false
        }
    );
    e.handle(15.0, Input::Tick);
    assert_eq!(e.phase(), Phase::Listening { contact_hint: true });
}

#[test]
fn starts_the_accelerometer_after_ecg_is_accepted() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    let actions = e.handle(3.1, Input::PmdControl(start_response(0, 0)));
    assert_eq!(actions, vec![Action::SendPmd(start_acc_command())]);
    e.handle(3.2, Input::PmdControl(start_response(2, 0)));
    assert_eq!(
        e.phase(),
        Phase::Arrival {
            streams: StreamSet::BOTH
        }
    );
}

#[test]
fn counts_an_already_running_stream_as_available() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    e.handle(3.1, Input::PmdControl(start_response(0, 6)));
    e.handle(3.2, Input::PmdControl(start_response(2, 6)));
    assert_eq!(
        e.phase(),
        Phase::Arrival {
            streams: StreamSet::BOTH
        }
    );
}

#[test]
fn offers_what_is_available_when_a_stream_is_refused() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    e.handle(3.1, Input::PmdControl(start_response(0, 0)));
    let actions = e.handle(3.2, Input::PmdControl(start_response(2, 3)));
    assert!(matches!(actions.as_slice(), [Action::Log(_)]));
    let ecg_only = StreamSet {
        ecg: true,
        acc: false,
    };
    assert_eq!(
        e.phase(),
        Phase::StreamsUnavailable {
            available: ecg_only
        }
    );
    e.handle(4.0, Input::Enter);
    assert_eq!(e.phase(), Phase::Arrival { streams: ecg_only });
}

#[test]
fn treats_a_silent_strap_as_streams_unavailable() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    e.handle(7.9, Input::Tick);
    assert_eq!(e.phase(), Phase::StartingStreams);
    e.handle(8.0, Input::Tick);
    assert_eq!(
        e.phase(),
        Phase::StreamsUnavailable {
            available: StreamSet::NONE
        }
    );
}

#[test]
fn straps_without_pmd_go_straight_to_arrival() {
    let mut e = engine(None, false);
    let actions = pass_signal_gate(&mut e);
    assert!(!actions.iter().any(|a| matches!(a, Action::SendPmd(_))));
    assert_eq!(
        e.phase(),
        Phase::Arrival {
            streams: StreamSet::NONE
        }
    );
}

#[test]
fn enter_begins_the_sit_with_a_bell_at_zero() {
    let mut e = engine(None, true);
    arrive(&mut e);
    let actions = e.handle(10.0, Input::Enter);
    assert_eq!(
        actions,
        vec![
            Action::Begin {
                streams: StreamSet::BOTH
            },
            Action::OpeningBell,
            Action::Record(event(0.0, EventKind::Bell)),
        ]
    );
    assert_eq!(e.elapsed(12.5), Some(2.5));
}

#[test]
fn nothing_is_recorded_before_the_sit_begins() {
    let mut e = engine(None, true);
    arrive(&mut e);
    let actions = e.handle(5.0, Input::HeartRate(hr_packet(1024)));
    assert_eq!(actions, vec![Action::Beats(vec![1000.0])]);
}

#[test]
fn records_heart_rate_relative_to_the_opening_bell() {
    let mut e = sitting(None);
    let actions = e.handle(12.5, Input::HeartRate(hr_packet(1024)));
    assert_eq!(
        records(&actions),
        vec![Entry::HeartRate(HeartRateSample {
            at: 2.5,
            bpm: 60,
            rr_ms: vec![1000.0],
            contact: Some(true),
        })]
    );
}

#[test]
fn records_ecg_and_accelerometer_frames_with_device_time() {
    let mut e = sitting(None);
    let ecg = e.handle(
        11.0,
        Input::PmdData(pmd_frame(0x00, 500, 0x00, &[0x10, 0x00, 0x00])),
    );
    let acc = e.handle(
        11.5,
        Input::PmdData(pmd_frame(0x02, 600, 0x01, &[1, 0, 2, 0, 3, 0])),
    );
    assert_eq!(
        records(&ecg),
        vec![Entry::Ecg(EcgFrame {
            device_time: 500,
            at: 1.0,
            samples: vec![16]
        })]
    );
    assert_eq!(
        records(&acc),
        vec![Entry::Acc(AccFrame {
            device_time: 600,
            at: 1.5,
            xyz: vec![1, 2, 3]
        })]
    );
}

#[test]
fn drops_frames_for_streams_that_did_not_start() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    e.handle(3.1, Input::PmdControl(start_response(0, 0)));
    e.handle(3.2, Input::PmdControl(start_response(2, 3)));
    e.handle(4.0, Input::Enter);
    e.handle(5.0, Input::Enter);
    let actions = e.handle(
        6.0,
        Input::PmdData(pmd_frame(0x02, 600, 0x01, &[1, 0, 2, 0, 3, 0])),
    );
    assert!(records(&actions).is_empty());
}

#[test]
fn records_contact_lost_and_restored() {
    let mut e = sitting(None);
    e.handle(11.0, Input::HeartRate(hr_packet(1024)));
    let lost = e.handle(12.0, Input::HeartRate(no_contact_packet()));
    let restored = e.handle(13.0, Input::HeartRate(hr_packet(1024)));
    assert_eq!(records(&lost)[0], event(2.0, EventKind::ContactLost));
    assert_eq!(
        records(&restored)[0],
        event(3.0, EventKind::ContactRestored)
    );
}

#[test]
fn records_a_disconnect_and_restarts_streams_after_reconnecting() {
    let mut e = sitting(None);
    assert_eq!(
        records(&e.handle(20.0, Input::Disconnected)),
        vec![event(10.0, EventKind::Disconnected)]
    );
    assert_eq!(
        e.handle(25.0, Input::Reconnected),
        vec![
            Action::Record(event(15.0, EventKind::Reconnected)),
            Action::SendPmd(start_ecg_command()),
        ]
    );
    assert_eq!(
        e.handle(25.5, Input::PmdControl(start_response(0, 0))),
        vec![Action::SendPmd(start_acc_command())]
    );
}

#[test]
fn the_timer_rings_the_closing_bell_and_finishes() {
    let mut e = sitting(Some(1));
    assert!(e.handle(69.9, Input::Tick).is_empty());
    assert_eq!(
        e.handle(70.0, Input::Tick),
        vec![
            Action::ClosingBell,
            Action::Record(event(60.0, EventKind::ClosingBell)),
            Action::Finished { ended_early: false },
        ]
    );
    assert_eq!(e.phase(), Phase::Done);
}

#[test]
fn the_timer_still_ends_the_sit_when_the_strap_never_comes_back() {
    let mut e = sitting(Some(1));
    e.handle(20.0, Input::Disconnected);
    assert!(
        e.handle(70.0, Input::Tick)
            .contains(&Action::Finished { ended_early: false })
    );
}

#[test]
fn an_open_ended_sit_never_times_out() {
    let mut e = sitting(None);
    assert!(e.handle(10_000.0, Input::Tick).is_empty());
    assert!(matches!(e.phase(), Phase::Sitting { .. }));
}

#[test]
fn quitting_while_sitting_ends_early_and_keeps_the_sit() {
    let mut e = sitting(None);
    let actions = e.handle(10.5, Input::Quit);
    assert_eq!(records(&actions), vec![event(0.5, EventKind::EndedEarly)]);
    assert!(actions.contains(&Action::Finished { ended_early: true }));
    assert_eq!(e.phase(), Phase::Done);
}

#[test]
fn quitting_before_the_sit_begins_records_nothing() {
    let mut e = engine(None, true);
    arrive(&mut e);
    assert_eq!(e.handle(5.0, Input::Quit), vec![Action::Quit]);
    assert_eq!(e.phase(), Phase::Done);
}

#[test]
fn malformed_packets_are_logged_not_fatal() {
    let mut e = sitting(None);
    let actions = e.handle(11.0, Input::HeartRate(vec![]));
    assert!(matches!(actions.as_slice(), [Action::Log(_)]));
    assert!(matches!(e.phase(), Phase::Sitting { .. }));
}
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `cargo test -p pilgrim-pulse-core --test sit`
Expected: FAIL to compile with "unresolved import `pulse_core::sit`".

- [ ] **Step 3: Implement**

**File:** `crates/pulse-core/src/sit.rs`
```rust
use crate::frame::{self, DataFrame};
use crate::hr::{self, Contact};
use crate::journal::Entry;
use crate::pmd::{self, MEASUREMENT_ACC, MEASUREMENT_ECG};
use crate::session::{AccFrame, EcgFrame, Event, EventKind, HeartRateSample};

pub const GOOD_PACKETS_TO_START: u32 = 3;
pub const CONTACT_HINT_AFTER_SECS: f64 = 15.0;
pub const STREAM_START_TIMEOUT_SECS: f64 = 5.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SitConfig {
    pub minutes: Option<u32>,
    pub has_pmd: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Input {
    HeartRate(Vec<u8>),
    PmdControl(Vec<u8>),
    PmdData(Vec<u8>),
    Disconnected,
    Reconnected,
    Enter,
    Quit,
    Tick,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct StreamSet {
    pub ecg: bool,
    pub acc: bool,
}

impl StreamSet {
    pub const BOTH: StreamSet = StreamSet {
        ecg: true,
        acc: true,
    };
    pub const NONE: StreamSet = StreamSet {
        ecg: false,
        acc: false,
    };
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Phase {
    Listening { contact_hint: bool },
    StartingStreams,
    StreamsUnavailable { available: StreamSet },
    Arrival { streams: StreamSet },
    Sitting { started: f64, streams: StreamSet },
    Done,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    SendPmd(Vec<u8>),
    Begin { streams: StreamSet },
    Record(Entry),
    Beats(Vec<f64>),
    OpeningBell,
    ClosingBell,
    Finished { ended_early: bool },
    Quit,
    Log(String),
}

#[derive(Debug, Clone, Copy, Default)]
struct StreamStart {
    ecg: Option<bool>,
    acc: Option<bool>,
    deadline: f64,
}

#[derive(Debug)]
pub struct SitEngine {
    config: SitConfig,
    phase: Phase,
    listening_since: f64,
    good_packets: u32,
    start: StreamStart,
    contact: Option<bool>,
    acc_restart_pending: bool,
}

impl SitEngine {
    pub fn new(config: SitConfig) -> SitEngine {
        SitEngine {
            config,
            phase: Phase::Listening {
                contact_hint: false,
            },
            listening_since: 0.0,
            good_packets: 0,
            start: StreamStart::default(),
            contact: None,
            acc_restart_pending: false,
        }
    }

    pub fn phase(&self) -> Phase {
        self.phase
    }

    pub fn elapsed(&self, now: f64) -> Option<f64> {
        match self.phase {
            Phase::Sitting { started, .. } => Some(now - started),
            _ => None,
        }
    }

    pub fn handle(&mut self, now: f64, input: Input) -> Vec<Action> {
        let mut actions = Vec::new();
        match input {
            Input::HeartRate(bytes) => self.on_heart_rate(now, &bytes, &mut actions),
            Input::PmdControl(bytes) => self.on_pmd_control(now, &bytes, &mut actions),
            Input::PmdData(bytes) => self.on_pmd_data(now, &bytes, &mut actions),
            Input::Disconnected => self.on_disconnected(now, &mut actions),
            Input::Reconnected => self.on_reconnected(now, &mut actions),
            Input::Enter => self.on_enter(now, &mut actions),
            Input::Quit => self.on_quit(now, &mut actions),
            Input::Tick => self.on_tick(now, &mut actions),
        }
        actions
    }

    fn on_heart_rate(&mut self, now: f64, bytes: &[u8], actions: &mut Vec<Action>) {
        let measurement = match hr::decode(bytes) {
            Ok(measurement) => measurement,
            Err(err) => {
                actions.push(Action::Log(format!("heart rate packet: {err}")));
                return;
            }
        };
        let rr_ms = measurement.rr_ms();
        let good = measurement.contact_ok() && !rr_ms.is_empty();
        if good {
            actions.push(Action::Beats(rr_ms.clone()));
        }
        match self.phase {
            Phase::Listening { .. } => {
                self.good_packets = if good { self.good_packets + 1 } else { 0 };
                if self.good_packets >= GOOD_PACKETS_TO_START {
                    self.signal_ready(now, actions);
                }
            }
            Phase::Sitting { started, .. } => {
                let at = now - started;
                let contact = match measurement.contact {
                    Contact::NotSupported => None,
                    Contact::Detected => Some(true),
                    Contact::NotDetected => Some(false),
                };
                if let Some(kind) = contact_change(self.contact, contact) {
                    actions.push(record_event(at, kind));
                }
                if contact.is_some() {
                    self.contact = contact;
                }
                actions.push(Action::Record(Entry::HeartRate(HeartRateSample {
                    at,
                    bpm: measurement.bpm,
                    rr_ms,
                    contact,
                })));
            }
            _ => {}
        }
    }

    fn signal_ready(&mut self, now: f64, actions: &mut Vec<Action>) {
        if self.config.has_pmd {
            self.start = StreamStart {
                ecg: None,
                acc: None,
                deadline: now + STREAM_START_TIMEOUT_SECS,
            };
            actions.push(Action::SendPmd(pmd::start_ecg_command()));
            self.phase = Phase::StartingStreams;
        } else {
            self.phase = Phase::Arrival {
                streams: StreamSet::NONE,
            };
        }
    }

    fn on_pmd_control(&mut self, now: f64, bytes: &[u8], actions: &mut Vec<Action>) {
        let response = match pmd::decode_control_response(bytes) {
            Ok(response) => response,
            Err(err) => {
                actions.push(Action::Log(format!("PMD control response: {err}")));
                return;
            }
        };
        if !response.is_start() {
            return;
        }
        if !response.accepted() {
            actions.push(Action::Log(format!(
                "strap refused to start measurement {} (status {})",
                response.measurement, response.status
            )));
        }
        match self.phase {
            Phase::StartingStreams => match response.measurement {
                MEASUREMENT_ECG if self.start.ecg.is_none() => {
                    self.start.ecg = Some(response.accepted());
                    self.start.deadline = now + STREAM_START_TIMEOUT_SECS;
                    actions.push(Action::SendPmd(pmd::start_acc_command()));
                }
                MEASUREMENT_ACC if self.start.acc.is_none() => {
                    self.start.acc = Some(response.accepted());
                    self.finish_stream_start();
                }
                _ => {}
            },
            Phase::Sitting { .. }
                if self.acc_restart_pending && response.measurement == MEASUREMENT_ECG =>
            {
                self.acc_restart_pending = false;
                actions.push(Action::SendPmd(pmd::start_acc_command()));
            }
            _ => {}
        }
    }

    fn finish_stream_start(&mut self) {
        let available = StreamSet {
            ecg: self.start.ecg == Some(true),
            acc: self.start.acc == Some(true),
        };
        self.phase = if available == StreamSet::BOTH {
            Phase::Arrival { streams: available }
        } else {
            Phase::StreamsUnavailable { available }
        };
    }

    fn on_pmd_data(&mut self, now: f64, bytes: &[u8], actions: &mut Vec<Action>) {
        let Phase::Sitting { started, streams } = self.phase else {
            return;
        };
        let at = now - started;
        match frame::decode_data(bytes) {
            Ok(DataFrame::Ecg {
                device_time,
                samples,
            }) if streams.ecg => actions.push(Action::Record(Entry::Ecg(EcgFrame {
                device_time,
                at,
                samples,
            }))),
            Ok(DataFrame::Acc { device_time, xyz }) if streams.acc => {
                actions.push(Action::Record(Entry::Acc(AccFrame {
                    device_time,
                    at,
                    xyz,
                })))
            }
            Ok(_) => {}
            Err(err) => actions.push(Action::Log(format!("PMD data frame: {err}"))),
        }
    }

    fn on_disconnected(&mut self, now: f64, actions: &mut Vec<Action>) {
        match self.phase {
            Phase::Sitting { started, .. } => {
                actions.push(record_event(now - started, EventKind::Disconnected));
            }
            Phase::Done => {}
            _ => {
                self.phase = Phase::Listening {
                    contact_hint: false,
                };
                self.listening_since = now;
                self.good_packets = 0;
            }
        }
    }

    fn on_reconnected(&mut self, now: f64, actions: &mut Vec<Action>) {
        let Phase::Sitting { started, streams } = self.phase else {
            return;
        };
        actions.push(record_event(now - started, EventKind::Reconnected));
        if streams.ecg {
            actions.push(Action::SendPmd(pmd::start_ecg_command()));
            self.acc_restart_pending = streams.acc;
        } else if streams.acc {
            actions.push(Action::SendPmd(pmd::start_acc_command()));
        }
    }

    fn on_enter(&mut self, now: f64, actions: &mut Vec<Action>) {
        match self.phase {
            Phase::StreamsUnavailable { available } => {
                self.phase = Phase::Arrival { streams: available };
            }
            Phase::Arrival { streams } => {
                self.phase = Phase::Sitting {
                    started: now,
                    streams,
                };
                self.contact = None;
                actions.push(Action::Begin { streams });
                actions.push(Action::OpeningBell);
                actions.push(record_event(0.0, EventKind::Bell));
            }
            _ => {}
        }
    }

    fn on_quit(&mut self, now: f64, actions: &mut Vec<Action>) {
        match self.phase {
            Phase::Sitting { started, .. } => {
                actions.push(record_event(now - started, EventKind::EndedEarly));
                actions.push(Action::Finished { ended_early: true });
            }
            Phase::Done => return,
            _ => actions.push(Action::Quit),
        }
        self.phase = Phase::Done;
    }

    fn on_tick(&mut self, now: f64, actions: &mut Vec<Action>) {
        match self.phase {
            Phase::Listening {
                contact_hint: false,
            } if now - self.listening_since >= CONTACT_HINT_AFTER_SECS => {
                self.phase = Phase::Listening { contact_hint: true };
            }
            Phase::StartingStreams if now >= self.start.deadline => {
                actions.push(Action::Log(
                    "strap didn't answer the request to start ECG and accelerometer streams"
                        .to_string(),
                ));
                self.start.ecg.get_or_insert(false);
                self.start.acc.get_or_insert(false);
                self.finish_stream_start();
            }
            Phase::Sitting { started, .. } => {
                let Some(minutes) = self.config.minutes else {
                    return;
                };
                let elapsed = now - started;
                if elapsed >= f64::from(minutes) * 60.0 {
                    actions.push(Action::ClosingBell);
                    actions.push(record_event(elapsed, EventKind::ClosingBell));
                    actions.push(Action::Finished { ended_early: false });
                    self.phase = Phase::Done;
                }
            }
            _ => {}
        }
    }
}

fn contact_change(previous: Option<bool>, current: Option<bool>) -> Option<EventKind> {
    match (previous, current) {
        (Some(true), Some(false)) => Some(EventKind::ContactLost),
        (Some(false), Some(true)) => Some(EventKind::ContactRestored),
        _ => None,
    }
}

fn record_event(at: f64, kind: EventKind) -> Action {
    Action::Record(Entry::Event(Event { at, kind }))
}
```

**File:** `crates/pulse-core/src/lib.rs`
```rust
//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod error;
pub mod frame;
pub mod hr;
pub mod journal;
pub mod pmd;
pub mod session;
pub mod sit;
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test -p pilgrim-pulse-core && cargo build -p pilgrim-pulse-core --target wasm32-unknown-unknown`
Expected: PASS, all core tests (21 in `sit`); wasm build succeeds.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core
git commit -m "Add the sit engine

The whole sit (signal gate, stream start, bells, timer, disconnects,
early quit) is one pure state machine, so the terminal and the web
can share it and every rule is testable without a strap.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: CLI arguments, paths, and settings

**Files:**
- Modify: `Cargo.toml`
- Create: `src/lib.rs`, `src/cli.rs`, `src/paths.rs`, `src/config.rs`
- Test: `tests/config.rs`, `tests/paths.rs`

**Interfaces:**
- Consumes: nothing from the core yet.
- Produces:
  - `pulse::cli::{Cli, Command::{Sit(SitArgs), Devices}, SitArgs { practice: Option<String>, minutes: Option<u32>, scene: Option<Scene>, bell: Option<BellMode>, verbose: bool, raw_log: bool }, Scene::Darkroom, BellMode::{Plain, Off}}`; `Scene::as_str(self) -> &'static str`. `SitArgs: Default`.
  - `pulse::paths::{Layout { config_file, state_file, sits, journal, raw, logs }, Layout::new(config_dir: &Path, data_dir: &Path) -> Layout, Layout::system() -> Result<Layout, PathError>, validate_base_dir(&Path) -> Result<(), PathError>, PathError}`.
  - `pulse::config::{Config { scene, bell, minutes, dot }, State { device: Option<String>, last_practice: Option<String> }, SitSettings { practice: String, minutes: Option<u32>, scene: Scene, bell: BellMode, dot: bool }, load_config(&Path) -> Result<Config>, load_state(&Path) -> Result<State>, save_state(&Path, &State) -> Result<()>, resolve_sit(&SitArgs, &Config, &State) -> Result<SitSettings>, DEFAULT_PRACTICE}`.

Precedence: flag, then `config.toml`, then the default. Practice: flag, then the last practice used (`state.toml`), then `breath`. Minutes must be 1–600. `config.toml` is the user's file and is only read; `state.toml` is pulse's own file.

- [ ] **Step 1: Add the CLI dependencies**

Every dependency Stage 1 needs is added now, so later tasks don't touch `Cargo.toml`.

**File:** `Cargo.toml`
```toml
[workspace]
members = ["crates/pulse-core"]

[package]
name = "pilgrim-pulse"
version = "0.1.0"
edition = "2024"
rust-version = "1.99"
license = "MIT"
description = "Record a Polar H10 while you meditate and turn each sit into art and insight."
repository = "https://github.com/walktalkmeditate/pilgrim-pulse"
keywords = ["meditation", "heart-rate", "hrv", "polar", "cli"]
categories = ["command-line-utilities"]

[features]
default = ["audio"]
audio = ["dep:cpal"]

[[bin]]
name = "pulse"
path = "src/main.rs"

[lib]
name = "pulse"
path = "src/lib.rs"

[dependencies]
pilgrim-pulse-core = { path = "crates/pulse-core", version = "0.1.0" }
anyhow = "1"
btleplug = "0.13"
chrono = { version = "0.4", default-features = false, features = ["clock", "std"] }
clap = { version = "4", features = ["derive"] }
cpal = { version = "0.15", optional = true }
crossterm = { version = "0.29", features = ["event-stream"] }
directories = "6"
futures = "0.3"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["macros", "rt-multi-thread", "sync", "time"] }
toml = "1"
uuid = { version = "1", features = ["v4"] }

[dev-dependencies]
tempfile = "3"
tokio = { version = "1", features = ["macros", "rt-multi-thread", "sync", "time", "test-util"] }

[profile.release]
opt-level = 3
lto = true
codegen-units = 1
strip = true
```

- [ ] **Step 2: Write the failing tests**

**File:** `tests/config.rs`
```rust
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
fn defaults_to_darkroom_a_plain_bell_and_the_dot() {
    let settings = resolve_sit(&SitArgs::default(), &Config::default(), &State::default()).unwrap();
    assert_eq!(settings.scene, Scene::Darkroom);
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
    };
    save_state(&path, &state).unwrap();
    assert_eq!(load_state(&path).unwrap(), state);
}
```

**File:** `tests/paths.rs`
```rust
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
    assert!(matches!(
        validate_base_dir(Path::new("/tmp/../etc")),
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
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `cargo test --test config --test paths`
Expected: FAIL to compile with "can't find crate for `pulse`" (no library target source yet).

- [ ] **Step 4: Implement**

**File:** `src/lib.rs`
```rust
pub mod cli;
pub mod config;
pub mod paths;
```

**File:** `src/cli.rs`
```rust
use clap::{Args, Parser, Subcommand, ValueEnum};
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
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Scene {
    Darkroom,
}

impl Scene {
    pub fn as_str(self) -> &'static str {
        match self {
            Scene::Darkroom => "darkroom",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BellMode {
    Plain,
    Off,
}
```

**File:** `src/paths.rs`
```rust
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
    pub journal: PathBuf,
    pub raw: PathBuf,
    pub logs: PathBuf,
}

impl Layout {
    pub fn new(config_dir: &Path, data_dir: &Path) -> Layout {
        Layout {
            config_file: config_dir.join("config.toml"),
            state_file: data_dir.join("state.toml"),
            sits: data_dir.join("sits"),
            journal: data_dir.join("journal"),
            raw: data_dir.join("raw"),
            logs: data_dir.join("logs"),
        }
    }

    pub fn system() -> Result<Layout, PathError> {
        Ok(Layout::new(&config_dir()?, &data_dir()?))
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
```

**File:** `src/config.rs`
```rust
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
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `cargo test --test config --test paths`
Expected: PASS, 9 + 5 tests.

- [ ] **Step 6: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add Cargo.toml Cargo.lock src/lib.rs src/cli.rs src/paths.rs src/config.rs tests/config.rs tests/paths.rs
git commit -m "Add CLI arguments, data paths, and sit settings

Flags win over config.toml, which wins over defaults; the last practice
is remembered in pulse's own state file so the user's config is never
rewritten.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Journal files, saving sits, and diagnostics

**Files:**
- Create: `src/journal.rs`, `src/store.rs`, `src/diagnostics.rs`
- Modify: `src/lib.rs`
- Test: `tests/store.rs`, `tests/diagnostics.rs`

**Interfaces:**
- Consumes: `Header`, `Entry`, `assemble`, `last_at`, `parse_journal` (Task 5); `Session`, `file_name` (Task 4); `Layout` (Task 7).
- Produces:
  - `pulse::journal::{JournalWriter, read, unfinished}`: `JournalWriter::create(dir: &Path, header: &Header) -> Result<JournalWriter>`, `append(&mut self, &Entry) -> Result<()>`, `flush(&mut self) -> Result<()>` (flush and `sync_data`), `path(&self) -> &Path`; `read(&Path) -> Result<(Header, Vec<Entry>)>`; `unfinished(dir: &Path) -> Result<Vec<PathBuf>>` (sorted `*.jsonl`; a missing dir is empty).
  - `pulse::store::{save, finalize, end_from_entries}`: `save(sits_dir: &Path, &Session) -> Result<PathBuf>` (atomic; `-2`, `-3`… when the name is taken); `finalize(journal_path: &Path, sits_dir: &Path, ended_at: Option<String>, note: Option<String>) -> Result<PathBuf>` (when `ended_at` is `None` the end is the start plus the last entry's `at`; removes the journal); `end_from_entries(started_at: &str, &[Entry]) -> Result<String>`.
  - `pulse::diagnostics::{Diagnostics, to_hex}`: `Diagnostics::none()`, `Diagnostics::open(&Layout, id: &str, verbose: bool, raw: bool) -> Result<Diagnostics>`, `line(&mut self, &str)`, `raw(&mut self, at: f64, source: &str, bytes: &[u8])`, `finish(&mut self) -> &[String]` (flushes; returns write failures so they can be printed after the sit).

Raw log lines are `{"at":…,"source":"hr"|"pmd-control"|"pmd-data","hex":"…"}`, in that key order (Task 12's capture script greps for it).

- [ ] **Step 1: Write the failing tests**

**File:** `tests/store.rs`
```rust
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use pulse::journal::{JournalWriter, read, unfinished};
use pulse::store::{end_from_entries, finalize};
use pulse_core::journal::{Entry, Header};
use pulse_core::session::{Device, Event, EventKind, HeartRateSample, Session};
use tempfile::tempdir;

fn header(id: &str) -> Header {
    Header {
        id: id.into(),
        started_at: "2026-12-16T07:30:00-08:00".into(),
        practice: "Body Scan".into(),
        scene: "darkroom".into(),
        recorded_by: "pulse test".into(),
        device: Device::from_advertised_name("Polar H10 A1B2C3D4", None),
        ecg: false,
        accelerometer: false,
    }
}

fn beat(at: f64) -> Entry {
    Entry::HeartRate(HeartRateSample {
        at,
        bpm: 60,
        rr_ms: vec![1000.0],
        contact: Some(true),
    })
}

fn event(at: f64, kind: EventKind) -> Entry {
    Entry::Event(Event { at, kind })
}

fn write_journal(dir: &Path, id: &str, entries: &[Entry]) -> PathBuf {
    let mut journal = JournalWriter::create(dir, &header(id)).unwrap();
    for entry in entries {
        journal.append(entry).unwrap();
    }
    journal.flush().unwrap();
    journal.path().to_path_buf()
}

#[test]
fn finalize_turns_a_journal_into_a_session_file_and_removes_the_journal() {
    let dir = tempdir().unwrap();
    let journal = write_journal(
        &dir.path().join("journal"),
        "a",
        &[event(0.0, EventKind::Bell), beat(1.0), beat(2.0)],
    );
    let saved = finalize(
        &journal,
        &dir.path().join("sits"),
        Some("2026-12-16T07:50:00-08:00".into()),
        Some("  calm ".into()),
    )
    .unwrap();
    assert_eq!(
        saved.file_name().unwrap(),
        "2026-12-16_0730_body-scan.pulse.json"
    );
    let session = Session::from_json(&fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.streams.heart_rate.len(), 2);
    assert_eq!(session.note.as_deref(), Some("calm"));
    assert_eq!(session.ended_at, "2026-12-16T07:50:00-08:00");
    assert!(!journal.exists());
}

#[test]
fn finalize_handles_a_sit_with_no_heartbeats() {
    let dir = tempdir().unwrap();
    let journal = write_journal(
        &dir.path().join("journal"),
        "a",
        &[
            event(0.0, EventKind::Bell),
            event(0.5, EventKind::EndedEarly),
        ],
    );
    let saved = finalize(
        &journal,
        &dir.path().join("sits"),
        Some("2026-12-16T07:30:01-08:00".into()),
        None,
    )
    .unwrap();
    let session = Session::from_json(&fs::read(&saved).unwrap()).unwrap();
    assert!(session.streams.heart_rate.is_empty());
    assert_eq!(session.events.len(), 2);
}

#[test]
fn a_second_sit_in_the_same_minute_gets_its_own_file() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let first = finalize(
        &write_journal(&dir.path().join("journal"), "a", &[]),
        &sits,
        Some("end".into()),
        None,
    )
    .unwrap();
    let second = finalize(
        &write_journal(&dir.path().join("journal"), "b", &[]),
        &sits,
        Some("end".into()),
        None,
    )
    .unwrap();
    assert_eq!(
        first.file_name().unwrap(),
        "2026-12-16_0730_body-scan.pulse.json"
    );
    assert_eq!(
        second.file_name().unwrap(),
        "2026-12-16_0730_body-scan-2.pulse.json"
    );
}

#[test]
fn recovery_dates_the_end_from_the_last_entry() {
    assert_eq!(
        end_from_entries("2026-12-16T07:30:00-08:00", &[beat(1.0), beat(754.4)]).unwrap(),
        "2026-12-16T07:42:34-08:00"
    );
}

#[test]
fn finalize_without_an_end_time_uses_the_journal() {
    let dir = tempdir().unwrap();
    let journal = write_journal(&dir.path().join("journal"), "a", &[beat(1.0), beat(2.0)]);
    let saved = finalize(&journal, &dir.path().join("sits"), None, None).unwrap();
    let session = Session::from_json(&fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.ended_at, "2026-12-16T07:30:02-08:00");
}

#[test]
fn reading_a_journal_survives_a_crash_mid_line() {
    let dir = tempdir().unwrap();
    let journal = write_journal(dir.path(), "a", &[beat(1.0), beat(2.0)]);
    let mut file = OpenOptions::new().append(true).open(&journal).unwrap();
    file.write_all(br#"{"kind":"heartRate","at":3.0,"bp"#)
        .unwrap();
    let (_, entries) = read(&journal).unwrap();
    assert_eq!(entries.len(), 2);
}

#[test]
fn reading_a_garbage_journal_names_the_file() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("x.jsonl");
    fs::write(&path, "not json\n").unwrap();
    let err = read(&path).unwrap_err();
    assert!(format!("{err:#}").contains("x.jsonl"));
}

#[test]
fn unfinished_lists_only_journals() {
    let dir = tempdir().unwrap();
    fs::write(dir.path().join("a.jsonl"), "").unwrap();
    fs::write(dir.path().join("b.txt"), "").unwrap();
    assert_eq!(
        unfinished(dir.path()).unwrap(),
        vec![dir.path().join("a.jsonl")]
    );
    assert!(unfinished(&dir.path().join("missing")).unwrap().is_empty());
}
```

**File:** `tests/diagnostics.rs`
```rust
use std::fs;

use pulse::diagnostics::{Diagnostics, to_hex};
use pulse::paths::Layout;
use tempfile::tempdir;

fn layout(root: &std::path::Path) -> Layout {
    Layout::new(&root.join("config"), &root.join("data"))
}

#[test]
fn hex_is_lowercase_and_unseparated() {
    assert_eq!(to_hex(&[0x16, 0x3C, 0x00, 0xFF]), "163c00ff");
}

#[test]
fn the_raw_log_writes_one_json_line_per_packet() {
    let dir = tempdir().unwrap();
    let layout = layout(dir.path());
    let mut diag = Diagnostics::open(&layout, "sit1", false, true).unwrap();
    diag.raw(1.25, "hr", &[0x16, 0x3c, 0x00, 0x04]);
    assert!(diag.finish().is_empty());
    assert_eq!(
        fs::read_to_string(layout.raw.join("sit1.jsonl")).unwrap(),
        "{\"at\":1.25,\"source\":\"hr\",\"hex\":\"163c0004\"}\n"
    );
}

#[test]
fn the_verbose_log_is_written_only_when_asked() {
    let dir = tempdir().unwrap();
    let layout = layout(dir.path());
    let mut quiet = Diagnostics::open(&layout, "sit1", false, false).unwrap();
    quiet.line("hello");
    assert!(quiet.finish().is_empty());
    assert!(!layout.logs.exists());

    let mut verbose = Diagnostics::open(&layout, "sit2", true, false).unwrap();
    verbose.line("hello");
    assert!(verbose.finish().is_empty());
    assert_eq!(
        fs::read_to_string(layout.logs.join("sit2.log")).unwrap(),
        "hello\n"
    );
}
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `cargo test --test store --test diagnostics`
Expected: FAIL to compile with "unresolved imports `pulse::journal`, `pulse::store`, `pulse::diagnostics`" and "unresolved import `pulse_core`".

- [ ] **Step 3: Implement**

**File:** `src/journal.rs`
```rust
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufWriter, Write};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use pulse_core::journal::{Entry, Header, parse_journal};
use serde::Serialize;

pub struct JournalWriter {
    writer: BufWriter<File>,
    path: PathBuf,
}

impl JournalWriter {
    pub fn create(dir: &Path, header: &Header) -> Result<JournalWriter> {
        fs::create_dir_all(dir).with_context(|| format!("couldn't create {}", dir.display()))?;
        let path = dir.join(format!("{}.jsonl", header.id));
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .with_context(|| format!("couldn't create {}", path.display()))?;
        let mut journal = JournalWriter {
            writer: BufWriter::new(file),
            path,
        };
        journal.write_line(header)?;
        journal.flush()?;
        Ok(journal)
    }

    pub fn append(&mut self, entry: &Entry) -> Result<()> {
        self.write_line(entry)
    }

    pub fn flush(&mut self) -> Result<()> {
        self.writer
            .flush()
            .and_then(|()| self.writer.get_ref().sync_data())
            .with_context(|| format!("couldn't save {}", self.path.display()))
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn write_line<T: Serialize>(&mut self, value: &T) -> Result<()> {
        serde_json::to_writer(&mut self.writer, value)
            .map_err(io::Error::from)
            .and_then(|()| self.writer.write_all(b"\n"))
            .with_context(|| format!("couldn't write {}", self.path.display()))
    }
}

pub fn read(path: &Path) -> Result<(Header, Vec<Entry>)> {
    let text =
        fs::read_to_string(path).with_context(|| format!("couldn't read {}", path.display()))?;
    parse_journal(&text).with_context(|| format!("couldn't read {}", path.display()))
}

pub fn unfinished(dir: &Path) -> Result<Vec<PathBuf>> {
    let listing = match fs::read_dir(dir) {
        Ok(listing) => listing,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(err).with_context(|| format!("couldn't list {}", dir.display())),
    };
    let mut paths = Vec::new();
    for entry in listing {
        let path = entry
            .with_context(|| format!("couldn't list {}", dir.display()))?
            .path();
        if path.extension().is_some_and(|ext| ext == "jsonl") {
            paths.push(path);
        }
    }
    paths.sort();
    Ok(paths)
}
```

**File:** `src/store.rs`
```rust
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use chrono::{DateTime, SecondsFormat, TimeDelta};
use pulse_core::journal::{Entry, assemble, last_at};
use pulse_core::session::{Session, file_name};

use crate::journal;

pub fn save(sits_dir: &Path, session: &Session) -> Result<PathBuf> {
    fs::create_dir_all(sits_dir)
        .with_context(|| format!("couldn't create {}", sits_dir.display()))?;
    let target = unique_path(
        sits_dir,
        &file_name(&session.started_at, &session.practice)?,
    );
    let temp = sits_dir.join(format!(".{}.tmp", session.id));
    fs::write(&temp, session.to_json()?)
        .with_context(|| format!("couldn't write {}", temp.display()))?;
    fs::rename(&temp, &target)
        .with_context(|| format!("couldn't move the sit into {}", target.display()))?;
    Ok(target)
}

fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let stem = name.trim_end_matches(".pulse.json");
    (2..)
        .map(|n| dir.join(format!("{stem}-{n}.pulse.json")))
        .find(|path| !path.exists())
        .expect("an unused file name exists")
}

pub fn finalize(
    journal_path: &Path,
    sits_dir: &Path,
    ended_at: Option<String>,
    note: Option<String>,
) -> Result<PathBuf> {
    let (header, entries) = journal::read(journal_path)?;
    let ended_at = match ended_at {
        Some(ended_at) => ended_at,
        None => end_from_entries(&header.started_at, &entries)?,
    };
    let session = assemble(header, entries, ended_at, note);
    let saved = save(sits_dir, &session)?;
    fs::remove_file(journal_path).with_context(|| {
        format!(
            "saved {} but couldn't remove {}",
            saved.display(),
            journal_path.display()
        )
    })?;
    Ok(saved)
}

pub fn end_from_entries(started_at: &str, entries: &[Entry]) -> Result<String> {
    let start = DateTime::parse_from_rfc3339(started_at)
        .with_context(|| format!("the unfinished sit has a bad start time {started_at:?}"))?;
    let end = start + TimeDelta::milliseconds((last_at(entries) * 1000.0).round() as i64);
    Ok(end.to_rfc3339_opts(SecondsFormat::Secs, false))
}
```

**File:** `src/diagnostics.rs`
```rust
use std::fs::{self, File};
use std::io::{self, BufWriter, Write};
use std::path::Path;

use anyhow::{Context, Result};
use serde::Serialize;

use crate::paths::Layout;

pub struct Diagnostics {
    log: Option<BufWriter<File>>,
    raw: Option<BufWriter<File>>,
    failures: Vec<String>,
}

#[derive(Serialize)]
struct RawLine<'a> {
    at: f64,
    source: &'a str,
    hex: String,
}

impl Diagnostics {
    pub fn none() -> Diagnostics {
        Diagnostics {
            log: None,
            raw: None,
            failures: Vec::new(),
        }
    }

    pub fn open(layout: &Layout, id: &str, verbose: bool, raw: bool) -> Result<Diagnostics> {
        Ok(Diagnostics {
            log: if verbose {
                Some(create(&layout.logs, &format!("{id}.log"))?)
            } else {
                None
            },
            raw: if raw {
                Some(create(&layout.raw, &format!("{id}.jsonl"))?)
            } else {
                None
            },
            failures: Vec::new(),
        })
    }

    pub fn line(&mut self, message: &str) {
        if let Some(log) = self.log.as_mut()
            && let Err(err) = writeln!(log, "{message}")
        {
            self.failures
                .push(format!("stopped writing the log file: {err}"));
            self.log = None;
        }
    }

    pub fn raw(&mut self, at: f64, source: &str, bytes: &[u8]) {
        let Some(raw) = self.raw.as_mut() else {
            return;
        };
        let line = RawLine {
            at,
            source,
            hex: to_hex(bytes),
        };
        let result = serde_json::to_writer(&mut *raw, &line)
            .map_err(io::Error::from)
            .and_then(|()| raw.write_all(b"\n"));
        if let Err(err) = result {
            self.failures
                .push(format!("stopped writing the raw Bluetooth log: {err}"));
            self.raw = None;
        }
    }

    pub fn finish(&mut self) -> &[String] {
        if let Some(log) = self.log.as_mut()
            && let Err(err) = log.flush()
        {
            self.failures
                .push(format!("couldn't finish the log file: {err}"));
        }
        if let Some(raw) = self.raw.as_mut()
            && let Err(err) = raw.flush()
        {
            self.failures
                .push(format!("couldn't finish the raw Bluetooth log: {err}"));
        }
        &self.failures
    }
}

pub fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn create(dir: &Path, name: &str) -> Result<BufWriter<File>> {
    fs::create_dir_all(dir).with_context(|| format!("couldn't create {}", dir.display()))?;
    let path = dir.join(name);
    let file =
        File::create(&path).with_context(|| format!("couldn't create {}", path.display()))?;
    Ok(BufWriter::new(file))
}
```

**File:** `src/lib.rs`
```rust
pub mod cli;
pub mod config;
pub mod diagnostics;
pub mod journal;
pub mod paths;
pub mod store;
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test --test store --test diagnostics`
Expected: PASS, 8 + 3 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add src tests/store.rs tests/diagnostics.rs
git commit -m "Save sits from journals and capture diagnostics

Session files are written atomically and never overwrite each other;
an unfinished journal can be finalized later with its end time taken
from the last thing it recorded. Log write failures are collected and
reported after the sit instead of being dropped.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: The sit driver

**Files:**
- Create: `src/device.rs`, `src/beat.rs`, `src/note.rs`, `src/bell.rs`, `src/sit.rs`
- Modify: `src/lib.rs`
- Test: `tests/sit_flow.rs`, `tests/beat.rs`, `tests/note.rs`, `tests/bell.rs`

**Interfaces:**
- Consumes: `SitEngine`, `SitConfig`, `Input`, `Action`, `Phase` (Task 6); `Header`, `Device` (Tasks 4–5); `SitSettings` (Task 7); `JournalWriter`, `Diagnostics`, `store::finalize` (Task 8).
- Produces:
  - `pulse::device::{DeviceEvent { HeartRate(Vec<u8>), PmdControl(Vec<u8>), PmdData(Vec<u8>), Disconnected, Reconnected, Problem(String) }, DeviceInfo { name: String, has_pmd: bool, firmware: Option<String> }, DeviceLink { info: DeviceInfo, events: mpsc::Receiver<DeviceEvent>, commands: mpsc::Sender<Vec<u8>> }}`; `DeviceEvent::raw(&self) -> Option<(&'static str, &[u8])>`, `DeviceEvent::into_input(self) -> Result<Input, String>`.
  - `pulse::beat::BeatPulse` with `push(&mut self, now: f64, rr_ms: &[f64])` and `glow(&mut self, now: f64) -> f32`.
  - `pulse::note::{NoteEditor, NoteStatus { Editing, Done(Option<String>) }, MAX_NOTE_CHARS}`; `NoteEditor::apply(&mut self, &KeyEvent) -> NoteStatus`, `text(&self) -> &str`.
  - `pulse::bell::{Bell (trait: fn ring(&self)), SilentBell, bowl_samples(sample_rate: u32) -> Vec<f32>, BELL_SECONDS}`.
  - `pulse::sit::{run_sit, SitSetup { id: String, settings: SitSettings, journal_dir: PathBuf, clock: fn() -> String }, SitOutcome { Quit, Saved { journal: PathBuf, ended_at: String, note: Option<String> } }, Frame<'a> { phase, practice, minutes, elapsed, show_time, glow, dot }, SitView (trait: render(&mut self, &Frame) -> Result<()>, render_note(&mut self, &str) -> Result<()>), NullView, SitKey { Enter, Quit, PeekTime }, sit_key(&KeyEvent) -> Option<SitKey>, TICK}`.
  - `run_sit(setup: &SitSetup, link: DeviceLink, keys: mpsc::Receiver<KeyEvent>, view: &mut dyn SitView, bell: &dyn Bell, diag: &mut Diagnostics) -> Result<SitOutcome>`.

`run_sit` owns the monotonic clock (`tokio::time::Instant`), ticks every 50 ms, feeds the engine, writes the journal (created on `Begin`, flushed every 2 s), rings bells, logs, and renders a `Frame` after every input. When the engine is `Done` it drops the device link (which ends the Bluetooth task) and, if a sit was recorded, collects the note from the same key channel. `t` shows the elapsed time for 3 seconds. A closed key channel ends the sit as if `q` were pressed.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/beat.rs`
```rust
use pulse::beat::BeatPulse;

#[test]
fn there_is_no_glow_before_any_beat() {
    assert_eq!(BeatPulse::default().glow(5.0), 0.0);
}

#[test]
fn a_beat_glows_fully_then_fades() {
    let mut pulse = BeatPulse::default();
    pulse.push(0.0, &[1000.0]);
    assert_eq!(pulse.glow(0.0), 1.0);
    assert!(pulse.glow(0.5) < 0.1);
}

#[test]
fn later_intervals_are_spaced_by_their_length() {
    let mut pulse = BeatPulse::default();
    pulse.push(0.0, &[1000.0, 1000.0]);
    assert!(pulse.glow(0.9) < 0.1);
    assert_eq!(pulse.glow(1.0), 1.0);
}

#[test]
fn a_backlog_of_beats_is_trimmed_to_stay_current() {
    let mut pulse = BeatPulse::default();
    pulse.push(0.0, &[100.0; 10]);
    assert_eq!(pulse.glow(0.0), 0.0);
    assert_eq!(pulse.glow(0.6), 1.0);
}
```

**File:** `tests/note.rs`
```rust
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::note::{MAX_NOTE_CHARS, NoteEditor, NoteStatus};

fn key(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn type_text(editor: &mut NoteEditor, text: &str) {
    for c in text.chars() {
        assert_eq!(editor.apply(&key(KeyCode::Char(c))), NoteStatus::Editing);
    }
}

#[test]
fn enter_returns_what_was_typed() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, "calm 🙏");
    assert_eq!(
        editor.apply(&key(KeyCode::Enter)),
        NoteStatus::Done(Some("calm 🙏".into()))
    );
}

#[test]
fn backspace_removes_the_last_character() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, "calmm");
    editor.apply(&key(KeyCode::Backspace));
    assert_eq!(editor.text(), "calm");
}

#[test]
fn a_blank_note_is_no_note() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, "   ");
    assert_eq!(editor.apply(&key(KeyCode::Enter)), NoteStatus::Done(None));
}

#[test]
fn escape_and_ctrl_c_skip_the_note() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, "abc");
    assert_eq!(editor.apply(&key(KeyCode::Esc)), NoteStatus::Done(None));
    let mut editor = NoteEditor::default();
    assert_eq!(
        editor.apply(&KeyEvent::new(KeyCode::Char('c'), KeyModifiers::CONTROL)),
        NoteStatus::Done(None)
    );
}

#[test]
fn the_note_stops_growing_at_the_limit() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, &"é".repeat(MAX_NOTE_CHARS + 5));
    assert_eq!(editor.text().chars().count(), MAX_NOTE_CHARS);
}
```

**File:** `tests/bell.rs`
```rust
use pulse::bell::{BELL_SECONDS, bowl_samples};

fn rms(samples: &[f32]) -> f32 {
    (samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32).sqrt()
}

#[test]
fn the_bowl_lasts_its_full_length() {
    assert_eq!(
        bowl_samples(48_000).len(),
        (48_000.0 * BELL_SECONDS) as usize
    );
}

#[test]
fn the_bowl_never_clips() {
    assert!(bowl_samples(48_000).iter().all(|s| s.abs() <= 0.25));
}

#[test]
fn the_bowl_fades_out() {
    let samples = bowl_samples(48_000);
    let tenth = 4_800;
    assert!(rms(&samples[samples.len() - tenth..]) < rms(&samples[..tenth]) * 0.1);
}
```

**File:** `tests/sit_flow.rs`
```rust
use std::time::Duration;

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::bell::SilentBell;
use pulse::cli::{BellMode, Scene};
use pulse::config::SitSettings;
use pulse::device::{DeviceEvent, DeviceInfo, DeviceLink};
use pulse::diagnostics::Diagnostics;
use pulse::sit::{NullView, SitKey, SitOutcome, SitSetup, run_sit, sit_key};
use pulse::store;
use pulse_core::pmd::{start_acc_command, start_ecg_command};
use pulse_core::session::{EventKind, Session};
use tempfile::tempdir;
use tokio::sync::mpsc;
use tokio::time::sleep;

fn press(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn hr_packet() -> Vec<u8> {
    vec![0x16, 60, 0x00, 0x04]
}

fn pmd_frame(measurement: u8, frame_type: u8, content: &[u8]) -> Vec<u8> {
    let mut bytes = vec![measurement];
    bytes.extend_from_slice(&1u64.to_le_bytes());
    bytes.push(frame_type);
    bytes.extend_from_slice(content);
    bytes
}

fn settings(minutes: Option<u32>) -> SitSettings {
    SitSettings {
        practice: "metta".into(),
        minutes,
        scene: Scene::Darkroom,
        bell: BellMode::Off,
        dot: true,
    }
}

fn fixed_clock() -> String {
    "2026-12-16T07:30:00-08:00".to_string()
}

#[test]
fn keys_map_to_sit_controls() {
    assert_eq!(sit_key(&press(KeyCode::Enter)), Some(SitKey::Enter));
    assert_eq!(sit_key(&press(KeyCode::Char('q'))), Some(SitKey::Quit));
    assert_eq!(sit_key(&press(KeyCode::Esc)), Some(SitKey::Quit));
    assert_eq!(
        sit_key(&KeyEvent::new(KeyCode::Char('c'), KeyModifiers::CONTROL)),
        Some(SitKey::Quit)
    );
    assert_eq!(sit_key(&press(KeyCode::Char('t'))), Some(SitKey::PeekTime));
    assert_eq!(sit_key(&press(KeyCode::Char('x'))), None);
}

#[tokio::test(start_paused = true)]
async fn records_a_timed_sit_from_signal_to_saved_file() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, mut command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "Polar H10 A1B2C3D4".into(),
            has_pmd: true,
            firmware: Some("3.1.1".into()),
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "test-sit".into(),
        settings: settings(Some(1)),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
    };

    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        assert_eq!(command_rx.recv().await.unwrap(), start_ecg_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x00, 0x00, 0x00]))
            .await
            .unwrap();
        assert_eq!(command_rx.recv().await.unwrap(), start_acc_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x02, 0x00, 0x00]))
            .await
            .unwrap();
        sleep(Duration::from_millis(200)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_millis(200)).await;
        for _ in 0..5 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            strap_tx
                .send(DeviceEvent::PmdData(pmd_frame(
                    0x00,
                    0x00,
                    &[0x10, 0x00, 0x00],
                )))
                .await
                .unwrap();
            strap_tx
                .send(DeviceEvent::PmdData(pmd_frame(
                    0x02,
                    0x01,
                    &[1, 0, 2, 0, 3, 0],
                )))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        sleep(Duration::from_secs(70)).await;
        for c in "calm".chars() {
            key_tx.send(press(KeyCode::Char(c))).await.unwrap();
        }
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
    });

    let outcome = run_sit(
        &setup,
        link,
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    strap.await.unwrap();

    let SitOutcome::Saved {
        journal,
        ended_at,
        note,
    } = outcome
    else {
        panic!("expected a saved sit, got {outcome:?}");
    };
    assert_eq!(note.as_deref(), Some("calm"));
    let saved = store::finalize(&journal, &dir.path().join("sits"), Some(ended_at), note).unwrap();
    assert_eq!(
        saved.file_name().unwrap(),
        "2026-12-16_0730_metta.pulse.json"
    );
    let session = Session::from_json(&std::fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.device.id, "A1B2C3D4");
    assert_eq!(session.device.firmware.as_deref(), Some("3.1.1"));
    assert_eq!(session.streams.heart_rate.len(), 5);
    assert_eq!(session.streams.ecg.as_ref().unwrap().frames.len(), 5);
    assert_eq!(
        session.streams.accelerometer.as_ref().unwrap().frames.len(),
        5
    );
    let kinds: Vec<EventKind> = session.events.iter().map(|e| e.kind).collect();
    assert_eq!(kinds, vec![EventKind::Bell, EventKind::ClosingBell]);
    assert!((session.events[1].at - 60.0).abs() < 0.1);
    assert!(!journal.exists());
}

#[tokio::test(start_paused = true)]
async fn quitting_before_the_bell_saves_nothing() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, _command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "TICKR".into(),
            has_pmd: false,
            firmware: None,
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "quit".into(),
        settings: settings(None),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
    };
    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        key_tx.send(press(KeyCode::Char('q'))).await.unwrap();
        strap_tx
    });

    let outcome = run_sit(
        &setup,
        link,
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    drop(strap.await.unwrap());
    assert_eq!(outcome, SitOutcome::Quit);
    assert!(!dir.path().join("journal").exists());
}
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `cargo test --test beat --test note --test bell --test sit_flow`
Expected: FAIL to compile with "unresolved imports `pulse::beat`, `pulse::note`, `pulse::bell`, `pulse::device`, `pulse::sit`".

- [ ] **Step 3: Implement**

**File:** `src/device.rs`
```rust
use pulse_core::sit::Input;
use tokio::sync::mpsc;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeviceEvent {
    HeartRate(Vec<u8>),
    PmdControl(Vec<u8>),
    PmdData(Vec<u8>),
    Disconnected,
    Reconnected,
    Problem(String),
}

impl DeviceEvent {
    pub fn raw(&self) -> Option<(&'static str, &[u8])> {
        match self {
            DeviceEvent::HeartRate(bytes) => Some(("hr", bytes.as_slice())),
            DeviceEvent::PmdControl(bytes) => Some(("pmd-control", bytes.as_slice())),
            DeviceEvent::PmdData(bytes) => Some(("pmd-data", bytes.as_slice())),
            _ => None,
        }
    }

    pub fn into_input(self) -> Result<Input, String> {
        match self {
            DeviceEvent::HeartRate(bytes) => Ok(Input::HeartRate(bytes)),
            DeviceEvent::PmdControl(bytes) => Ok(Input::PmdControl(bytes)),
            DeviceEvent::PmdData(bytes) => Ok(Input::PmdData(bytes)),
            DeviceEvent::Disconnected => Ok(Input::Disconnected),
            DeviceEvent::Reconnected => Ok(Input::Reconnected),
            DeviceEvent::Problem(message) => Err(message),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeviceInfo {
    pub name: String,
    pub has_pmd: bool,
    pub firmware: Option<String>,
}

pub struct DeviceLink {
    pub info: DeviceInfo,
    pub events: mpsc::Receiver<DeviceEvent>,
    pub commands: mpsc::Sender<Vec<u8>>,
}
```

**File:** `src/beat.rs`
```rust
use std::collections::VecDeque;

const DECAY_SECS: f32 = 0.18;
const MAX_QUEUED_BEATS: usize = 4;

#[derive(Debug, Default)]
pub struct BeatPulse {
    upcoming: VecDeque<f64>,
    last_beat: Option<f64>,
}

impl BeatPulse {
    pub fn push(&mut self, now: f64, rr_ms: &[f64]) {
        for &rr in rr_ms {
            let next = match self.upcoming.back() {
                Some(&last) => (last + rr / 1000.0).max(now),
                None => now,
            };
            self.upcoming.push_back(next);
        }
        while self.upcoming.len() > MAX_QUEUED_BEATS {
            self.upcoming.pop_front();
        }
    }

    pub fn glow(&mut self, now: f64) -> f32 {
        while let Some(&next) = self.upcoming.front() {
            if next > now {
                break;
            }
            self.last_beat = Some(next);
            self.upcoming.pop_front();
        }
        self.last_beat
            .map_or(0.0, |beat| (-((now - beat) as f32) / DECAY_SECS).exp())
    }
}
```

**File:** `src/note.rs`
```rust
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

pub const MAX_NOTE_CHARS: usize = 280;

#[derive(Debug, Default)]
pub struct NoteEditor {
    text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NoteStatus {
    Editing,
    Done(Option<String>),
}

impl NoteEditor {
    pub fn text(&self) -> &str {
        &self.text
    }

    pub fn apply(&mut self, key: &KeyEvent) -> NoteStatus {
        match key.code {
            KeyCode::Enter => {
                NoteStatus::Done(Some(self.text.clone()).filter(|t| !t.trim().is_empty()))
            }
            KeyCode::Esc => NoteStatus::Done(None),
            KeyCode::Char('c') if key.modifiers.contains(KeyModifiers::CONTROL) => {
                NoteStatus::Done(None)
            }
            KeyCode::Backspace => {
                self.text.pop();
                NoteStatus::Editing
            }
            KeyCode::Char(c) => {
                if self.text.chars().count() < MAX_NOTE_CHARS {
                    self.text.push(c);
                }
                NoteStatus::Editing
            }
            _ => NoteStatus::Editing,
        }
    }
}
```

**File:** `src/bell.rs`
```rust
use std::f32::consts::TAU;

pub const BELL_SECONDS: f32 = 6.0;
const FUNDAMENTAL_HZ: f32 = 262.0;
const PEAK: f32 = 0.25;
const ATTACK_SECS: f32 = 0.005;
const PARTIALS: [(f32, f32, f32); 5] = [
    (1.0, 1.0, 0.6),
    (1.004, 0.6, 0.6),
    (2.76, 0.5, 0.9),
    (5.40, 0.25, 1.4),
    (8.93, 0.12, 2.0),
];

pub trait Bell {
    fn ring(&self);
}

pub struct SilentBell;

impl Bell for SilentBell {
    fn ring(&self) {}
}

pub fn bowl_samples(sample_rate: u32) -> Vec<f32> {
    let rate = sample_rate as f32;
    let count = (rate * BELL_SECONDS) as usize;
    let norm: f32 = PARTIALS.iter().map(|&(_, amplitude, _)| amplitude).sum();
    (0..count)
        .map(|i| {
            let t = i as f32 / rate;
            let attack = (t / ATTACK_SECS).min(1.0);
            let tone: f32 = PARTIALS
                .iter()
                .map(|&(ratio, amplitude, decay)| {
                    amplitude * (-decay * t).exp() * (TAU * FUNDAMENTAL_HZ * ratio * t).sin()
                })
                .sum();
            PEAK * attack * tone / norm
        })
        .collect()
}
```

**File:** `src/sit.rs`
```rust
use std::path::PathBuf;
use std::time::Duration;

use anyhow::{Result, bail};
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse_core::journal::Header;
use pulse_core::session::Device;
use pulse_core::sit::{Action, Input, Phase, SitConfig, SitEngine};
use tokio::sync::mpsc;
use tokio::time::{Instant, MissedTickBehavior, interval};

use crate::beat::BeatPulse;
use crate::bell::Bell;
use crate::config::SitSettings;
use crate::device::DeviceLink;
use crate::diagnostics::Diagnostics;
use crate::journal::JournalWriter;
use crate::note::{NoteEditor, NoteStatus};

pub const TICK: Duration = Duration::from_millis(50);
const FLUSH_EVERY_SECS: f64 = 2.0;
const PEEK_SECS: f64 = 3.0;

pub struct SitSetup {
    pub id: String,
    pub settings: SitSettings,
    pub journal_dir: PathBuf,
    pub clock: fn() -> String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum SitOutcome {
    Quit,
    Saved {
        journal: PathBuf,
        ended_at: String,
        note: Option<String>,
    },
}

pub struct Frame<'a> {
    pub phase: Phase,
    pub practice: &'a str,
    pub minutes: Option<u32>,
    pub elapsed: Option<f64>,
    pub show_time: bool,
    pub glow: f32,
    pub dot: bool,
}

pub trait SitView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()>;
    fn render_note(&mut self, text: &str) -> Result<()>;
}

pub struct NullView;

impl SitView for NullView {
    fn render(&mut self, _frame: &Frame<'_>) -> Result<()> {
        Ok(())
    }

    fn render_note(&mut self, _text: &str) -> Result<()> {
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SitKey {
    Enter,
    Quit,
    PeekTime,
}

pub fn sit_key(key: &KeyEvent) -> Option<SitKey> {
    match key.code {
        KeyCode::Enter => Some(SitKey::Enter),
        KeyCode::Esc | KeyCode::Char('q') => Some(SitKey::Quit),
        KeyCode::Char('c') if key.modifiers.contains(KeyModifiers::CONTROL) => Some(SitKey::Quit),
        KeyCode::Char('t') => Some(SitKey::PeekTime),
        _ => None,
    }
}

pub async fn run_sit(
    setup: &SitSetup,
    link: DeviceLink,
    mut keys: mpsc::Receiver<KeyEvent>,
    view: &mut dyn SitView,
    bell: &dyn Bell,
    diag: &mut Diagnostics,
) -> Result<SitOutcome> {
    let DeviceLink {
        info,
        mut events,
        commands,
    } = link;
    let clock = Instant::now();
    let mut engine = SitEngine::new(SitConfig {
        minutes: setup.settings.minutes,
        has_pmd: info.has_pmd,
    });
    let mut ticker = interval(TICK);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut journal: Option<JournalWriter> = None;
    let mut beats = BeatPulse::default();
    let mut peek_until = f64::NEG_INFINITY;
    let mut last_flush = 0.0;
    let mut ended_at: Option<String> = None;
    let mut device_open = true;

    while engine.phase() != Phase::Done {
        let input = tokio::select! {
            event = events.recv(), if device_open => match event {
                Some(event) => {
                    if let Some((source, bytes)) = event.raw() {
                        diag.raw(seconds(clock), source, bytes);
                    }
                    match event.into_input() {
                        Ok(input) => Some(input),
                        Err(problem) => {
                            diag.line(&problem);
                            None
                        }
                    }
                }
                None => {
                    device_open = false;
                    diag.line("the Bluetooth connection closed");
                    Some(Input::Disconnected)
                }
            },
            key = keys.recv() => match key {
                Some(key) => match sit_key(&key) {
                    Some(SitKey::Enter) => Some(Input::Enter),
                    Some(SitKey::Quit) => Some(Input::Quit),
                    Some(SitKey::PeekTime) => {
                        peek_until = seconds(clock) + PEEK_SECS;
                        None
                    }
                    None => None,
                },
                None => {
                    diag.line("keyboard input closed; ending the sit");
                    Some(Input::Quit)
                }
            },
            _ = ticker.tick() => Some(Input::Tick),
        };

        let now = seconds(clock);
        if let Some(input) = input {
            for action in engine.handle(now, input) {
                match action {
                    Action::SendPmd(bytes) => {
                        if commands.send(bytes).await.is_err() {
                            diag.line(
                                "couldn't send a command to the strap: the connection closed",
                            );
                        }
                    }
                    Action::Begin { streams } => {
                        let header = Header {
                            id: setup.id.clone(),
                            started_at: (setup.clock)(),
                            practice: setup.settings.practice.clone(),
                            scene: setup.settings.scene.as_str().to_string(),
                            recorded_by: format!("pulse {} (cli)", env!("CARGO_PKG_VERSION")),
                            device: Device::from_advertised_name(&info.name, info.firmware.clone()),
                            ecg: streams.ecg,
                            accelerometer: streams.acc,
                        };
                        journal = Some(JournalWriter::create(&setup.journal_dir, &header)?);
                        last_flush = now;
                    }
                    Action::Record(entry) => match journal.as_mut() {
                        Some(journal) => journal.append(&entry)?,
                        None => bail!("the sit recorded data before it began"),
                    },
                    Action::Beats(rr_ms) => beats.push(now, &rr_ms),
                    Action::OpeningBell | Action::ClosingBell => bell.ring(),
                    Action::Finished { .. } => ended_at = Some((setup.clock)()),
                    Action::Quit => {}
                    Action::Log(message) => diag.line(&message),
                }
            }
        }

        if let Some(journal) = journal.as_mut()
            && now - last_flush >= FLUSH_EVERY_SECS
        {
            journal.flush()?;
            last_flush = now;
        }

        view.render(&Frame {
            phase: engine.phase(),
            practice: &setup.settings.practice,
            minutes: setup.settings.minutes,
            elapsed: engine.elapsed(now),
            show_time: now < peek_until,
            glow: beats.glow(now),
            dot: setup.settings.dot,
        })?;
    }

    drop(commands);
    drop(events);
    let (Some(mut journal), Some(ended_at)) = (journal, ended_at) else {
        return Ok(SitOutcome::Quit);
    };
    journal.flush()?;
    let note = ask_note(&mut keys, view).await?;
    Ok(SitOutcome::Saved {
        journal: journal.path().to_path_buf(),
        ended_at,
        note,
    })
}

async fn ask_note(
    keys: &mut mpsc::Receiver<KeyEvent>,
    view: &mut dyn SitView,
) -> Result<Option<String>> {
    let mut editor = NoteEditor::default();
    view.render_note(editor.text())?;
    while let Some(key) = keys.recv().await {
        match editor.apply(&key) {
            NoteStatus::Editing => view.render_note(editor.text())?,
            NoteStatus::Done(note) => return Ok(note),
        }
    }
    Ok(None)
}

fn seconds(start: Instant) -> f64 {
    start.elapsed().as_secs_f64()
}
```

**File:** `src/lib.rs`
```rust
pub mod beat;
pub mod bell;
pub mod cli;
pub mod config;
pub mod device;
pub mod diagnostics;
pub mod journal;
pub mod note;
pub mod paths;
pub mod sit;
pub mod store;
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test --test beat --test note --test bell --test sit_flow`
Expected: PASS, 4 + 5 + 3 + 3 tests.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add src tests/beat.rs tests/note.rs tests/bell.rs tests/sit_flow.rs
git commit -m "Drive a sit end to end through channels

run_sit connects the engine to a device link, a key channel, a view,
a bell, and the journal, so a whole sit (signal gate to saved file and
note) runs in tests against a fake strap with paused time.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: The Darkroom screen, keys, and the audio bell

**Files:**
- Create: `src/darkroom.rs`, `src/keys.rs`, `src/audio.rs`
- Modify: `src/lib.rs`
- Test: `tests/darkroom.rs`

**Interfaces:**
- Consumes: `Frame`, `SitView` (Task 9); `Phase`, `StreamSet` (Task 6); `Bell`, `bowl_samples` (Task 9).
- Produces:
  - `pulse::darkroom::{TerminalGuard, DarkroomView, caption, place, Placement, dot_color}`: `TerminalGuard::enter() -> io::Result<TerminalGuard>` (raw mode, alternate screen, hidden cursor; restored on drop and on panic unwinding); `DarkroomView::new()` implementing `SitView`; `caption(&Frame) -> Vec<String>`; `place(width: u16, height: u16, show_dot: bool, lines: &[String]) -> Placement { dot: Option<(u16, u16)>, lines: Vec<(u16, u16, String)> }`; `dot_color(glow: f32) -> crossterm::style::Color`.
  - `pulse::keys::spawn() -> (mpsc::Receiver<KeyEvent>, JoinHandle<io::Result<()>>)` (key presses only).
  - `pulse::audio::CpalBell` (feature `audio`): `try_open() -> Option<CpalBell>`, implements `Bell`.

Copy is lowercase and quiet. During the sit the screen is the dark paper color with one faint dot that brightens on each heartbeat (hidden when `dot = false`). Text appears only before the bell, after `t`, and for the note.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/darkroom.rs`
```rust
use crossterm::style::Color;
use pulse::darkroom::{caption, dot_color, place};
use pulse::sit::Frame;
use pulse_core::sit::{Phase, StreamSet};

fn frame(phase: Phase) -> Frame<'static> {
    Frame {
        phase,
        practice: "metta",
        minutes: Some(20),
        elapsed: None,
        show_time: false,
        glow: 0.0,
        dot: true,
    }
}

#[test]
fn listening_says_so_and_adds_a_hint_when_contact_is_missing() {
    assert_eq!(
        caption(&frame(Phase::Listening {
            contact_hint: false
        })),
        vec!["listening for your heart…"]
    );
    let hinted = caption(&frame(Phase::Listening { contact_hint: true }));
    assert_eq!(hinted.len(), 2);
    assert!(hinted[1].contains("wet the strap"));
}

#[test]
fn starting_streams_says_the_sensors_are_waking() {
    assert_eq!(
        caption(&frame(Phase::StartingStreams)),
        vec!["waking the strap's sensors…"]
    );
}

#[test]
fn unavailable_streams_name_what_is_missing() {
    let none = caption(&frame(Phase::StreamsUnavailable {
        available: StreamSet::NONE,
    }));
    assert_eq!(none[0], "the strap didn't start ECG or breath sensing.");
    let ecg_only = caption(&frame(Phase::StreamsUnavailable {
        available: StreamSet {
            ecg: true,
            acc: false,
        },
    }));
    assert_eq!(ecg_only[0], "the strap didn't start breath sensing.");
    assert!(ecg_only[1].contains("enter"));
}

#[test]
fn arrival_shows_practice_length_and_what_will_be_recorded() {
    assert_eq!(
        caption(&frame(Phase::Arrival {
            streams: StreamSet::BOTH
        })),
        vec!["metta · 20 min", "enter to begin · q to quit"]
    );
    let mut open_ended = frame(Phase::Arrival {
        streams: StreamSet::NONE,
    });
    open_ended.minutes = None;
    assert_eq!(
        caption(&open_ended)[0],
        "metta · open-ended · heartbeats only"
    );
}

#[test]
fn the_sit_itself_shows_nothing_unless_asked_for_the_time() {
    let mut sitting = frame(Phase::Sitting {
        started: 0.0,
        streams: StreamSet::BOTH,
    });
    sitting.elapsed = Some(754.2);
    assert!(caption(&sitting).is_empty());
    sitting.show_time = true;
    assert_eq!(caption(&sitting), vec!["12:34"]);
    assert!(caption(&frame(Phase::Done)).is_empty());
}

#[test]
fn the_dot_sits_in_the_middle_with_captions_below() {
    let placement = place(20, 10, true, &["abcd".to_string()]);
    assert_eq!(placement.dot, Some((10, 4)));
    assert_eq!(placement.lines, vec![(8, 6, "abcd".to_string())]);
}

#[test]
fn placement_survives_tiny_terminals() {
    assert_eq!(place(0, 0, true, &["x".to_string()]).dot, None);
    let one = place(1, 1, true, &["listening…".to_string()]);
    assert_eq!(one.dot, Some((0, 0)));
    assert!(one.lines.is_empty());
    let narrow = place(10, 5, false, &["a much longer line than ten".to_string()]);
    assert_eq!(narrow.dot, None);
    assert_eq!(narrow.lines, vec![(0, 4, "a much lon".to_string())]);
}

#[test]
fn the_dot_brightens_with_the_glow_and_clamps() {
    assert_eq!(
        dot_color(0.0),
        Color::Rgb {
            r: 58,
            g: 51,
            b: 44
        }
    );
    assert_eq!(
        dot_color(1.0),
        Color::Rgb {
            r: 201,
            g: 183,
            b: 156
        }
    );
    assert_eq!(dot_color(7.0), dot_color(1.0));
}
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `cargo test --test darkroom`
Expected: FAIL to compile with "unresolved import `pulse::darkroom`".

- [ ] **Step 3: Implement**

**File:** `src/darkroom.rs`
```rust
use std::io::{self, Stdout, Write};

use anyhow::Result;
use crossterm::cursor::{Hide, MoveTo, Show};
use crossterm::style::{Color, Print, SetBackgroundColor, SetForegroundColor};
use crossterm::terminal::{self, Clear, ClearType, EnterAlternateScreen, LeaveAlternateScreen};
use crossterm::{execute, queue};
use pulse_core::sit::{Phase, StreamSet};

use crate::sit::{Frame, SitView};

const PAPER: (u8, u8, u8) = (20, 18, 16);
const DOT_REST: (u8, u8, u8) = (58, 51, 44);
const DOT_PEAK: (u8, u8, u8) = (201, 183, 156);
const INK: (u8, u8, u8) = (120, 108, 96);
const DOT: &str = "●";

pub struct TerminalGuard;

impl TerminalGuard {
    pub fn enter() -> io::Result<TerminalGuard> {
        terminal::enable_raw_mode()?;
        execute!(io::stdout(), EnterAlternateScreen, Hide)?;
        Ok(TerminalGuard)
    }
}

impl Drop for TerminalGuard {
    fn drop(&mut self) {
        let _ = execute!(io::stdout(), Show, LeaveAlternateScreen);
        let _ = terminal::disable_raw_mode();
    }
}

pub fn caption(frame: &Frame<'_>) -> Vec<String> {
    match frame.phase {
        Phase::Listening { contact_hint } => {
            let mut lines = vec!["listening for your heart…".to_string()];
            if contact_hint {
                lines.push(
                    "no skin contact yet. wet the strap's electrodes and wait a moment."
                        .to_string(),
                );
            }
            lines
        }
        Phase::StartingStreams => vec!["waking the strap's sensors…".to_string()],
        Phase::StreamsUnavailable { available } => vec![
            format!("the strap didn't start {}.", missing(available)),
            "enter to continue with what's available · q to quit".to_string(),
        ],
        Phase::Arrival { streams } => vec![
            arrival_line(frame.practice, frame.minutes, streams),
            "enter to begin · q to quit".to_string(),
        ],
        Phase::Sitting { .. } if frame.show_time => frame
            .elapsed
            .map(|elapsed| vec![clock_text(elapsed)])
            .unwrap_or_default(),
        Phase::Sitting { .. } | Phase::Done => Vec::new(),
    }
}

fn missing(available: StreamSet) -> &'static str {
    match (available.ecg, available.acc) {
        (false, false) => "ECG or breath sensing",
        (true, false) => "breath sensing",
        (false, true) => "ECG",
        (true, true) => "anything it was missing",
    }
}

fn arrival_line(practice: &str, minutes: Option<u32>, streams: StreamSet) -> String {
    let length = minutes.map_or_else(|| "open-ended".to_string(), |m| format!("{m} min"));
    let recording = match (streams.ecg, streams.acc) {
        (true, true) => "",
        (false, false) => " · heartbeats only",
        (true, false) => " · no breath sensing",
        (false, true) => " · no ECG",
    };
    format!("{practice} · {length}{recording}")
}

fn clock_text(elapsed: f64) -> String {
    let total = elapsed.max(0.0) as u64;
    format!("{}:{:02}", total / 60, total % 60)
}

#[derive(Debug, PartialEq, Eq)]
pub struct Placement {
    pub dot: Option<(u16, u16)>,
    pub lines: Vec<(u16, u16, String)>,
}

pub fn place(width: u16, height: u16, show_dot: bool, lines: &[String]) -> Placement {
    if width == 0 || height == 0 {
        return Placement {
            dot: None,
            lines: Vec::new(),
        };
    }
    let dot_row = height.saturating_sub(1) / 2;
    let placed = lines
        .iter()
        .enumerate()
        .filter_map(|(i, line)| {
            let row = dot_row
                .checked_add(2)?
                .checked_add(u16::try_from(i).ok()?)?;
            if row >= height {
                return None;
            }
            let text: String = line.chars().take(usize::from(width)).collect();
            let len = u16::try_from(text.chars().count()).ok()?;
            Some(((width - len) / 2, row, text))
        })
        .collect();
    Placement {
        dot: show_dot.then_some((width / 2, dot_row)),
        lines: placed,
    }
}

pub fn dot_color(glow: f32) -> Color {
    let t = glow.clamp(0.0, 1.0);
    let mix = |a: u8, b: u8| (f32::from(a) + (f32::from(b) - f32::from(a)) * t).round() as u8;
    Color::Rgb {
        r: mix(DOT_REST.0, DOT_PEAK.0),
        g: mix(DOT_REST.1, DOT_PEAK.1),
        b: mix(DOT_REST.2, DOT_PEAK.2),
    }
}

fn rgb((r, g, b): (u8, u8, u8)) -> Color {
    Color::Rgb { r, g, b }
}

pub struct DarkroomView {
    out: Stdout,
    last: Option<(u16, u16, Vec<String>)>,
}

impl DarkroomView {
    pub fn new() -> DarkroomView {
        DarkroomView {
            out: io::stdout(),
            last: None,
        }
    }

    fn clear_with(&mut self, placement: &Placement) -> io::Result<()> {
        queue!(
            self.out,
            SetBackgroundColor(rgb(PAPER)),
            Clear(ClearType::All),
            SetForegroundColor(rgb(INK))
        )?;
        for (x, y, text) in &placement.lines {
            queue!(self.out, MoveTo(*x, *y), Print(text))?;
        }
        Ok(())
    }
}

impl Default for DarkroomView {
    fn default() -> DarkroomView {
        DarkroomView::new()
    }
}

impl SitView for DarkroomView {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        let (width, height) = terminal::size()?;
        let lines = caption(frame);
        let show_dot = match frame.phase {
            Phase::Sitting { .. } => frame.dot,
            Phase::Done => false,
            _ => true,
        };
        let placement = place(width, height, show_dot, &lines);
        let key = (width, height, lines);
        if self.last.as_ref() != Some(&key) {
            self.clear_with(&placement)?;
            self.last = Some(key);
        }
        if let Some((x, y)) = placement.dot {
            queue!(
                self.out,
                MoveTo(x, y),
                SetForegroundColor(dot_color(frame.glow)),
                Print(DOT)
            )?;
        }
        self.out.flush()?;
        Ok(())
    }

    fn render_note(&mut self, text: &str) -> Result<()> {
        let (width, height) = terminal::size()?;
        let lines = vec![
            "a word about this sit? enter to save · esc to skip".to_string(),
            format!("{text}▏"),
        ];
        let placement = place(width, height, false, &lines);
        self.clear_with(&placement)?;
        self.out.flush()?;
        self.last = None;
        Ok(())
    }
}
```

**File:** `src/keys.rs`
```rust
use std::io;

use crossterm::event::{Event, EventStream, KeyEvent, KeyEventKind};
use futures::StreamExt;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

pub fn spawn() -> (mpsc::Receiver<KeyEvent>, JoinHandle<io::Result<()>>) {
    let (tx, rx) = mpsc::channel(32);
    let task = tokio::spawn(async move {
        let mut stream = EventStream::new();
        while let Some(event) = stream.next().await {
            let Event::Key(key) = event? else {
                continue;
            };
            if key.kind == KeyEventKind::Press && tx.send(key).await.is_err() {
                break;
            }
        }
        Ok(())
    });
    (rx, task)
}
```

**File:** `src/audio.rs`
```rust
use std::sync::{Arc, Mutex};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

use crate::bell::{Bell, bowl_samples};

pub struct CpalBell {
    playhead: Arc<Mutex<Option<usize>>>,
    _stream: cpal::Stream,
}

impl CpalBell {
    pub fn try_open() -> Option<CpalBell> {
        let host = cpal::default_host();
        let device = host.default_output_device()?;
        let config = device.default_output_config().ok()?;
        let channels = usize::from(config.channels()).max(1);
        let samples = Arc::new(bowl_samples(config.sample_rate().0));
        let playhead = Arc::new(Mutex::new(None::<usize>));
        let stream_playhead = Arc::clone(&playhead);
        let stream = device
            .build_output_stream(
                &config.into(),
                move |data: &mut [f32], _: &cpal::OutputCallbackInfo| {
                    let mut head = stream_playhead.lock().unwrap_or_else(|p| p.into_inner());
                    for frame in data.chunks_mut(channels) {
                        let sample = match *head {
                            Some(i) if i < samples.len() => {
                                *head = Some(i + 1);
                                samples[i]
                            }
                            _ => {
                                *head = None;
                                0.0
                            }
                        };
                        frame.fill(sample);
                    }
                },
                |err| eprintln!("pulse: audio stream error: {err}"),
                None,
            )
            .ok()?;
        stream.play().ok()?;
        Some(CpalBell {
            playhead,
            _stream: stream,
        })
    }
}

impl Bell for CpalBell {
    fn ring(&self) {
        *self.playhead.lock().unwrap_or_else(|p| p.into_inner()) = Some(0);
    }
}
```

**File:** `src/lib.rs`
```rust
#[cfg(feature = "audio")]
pub mod audio;
pub mod beat;
pub mod bell;
pub mod cli;
pub mod config;
pub mod darkroom;
pub mod device;
pub mod diagnostics;
pub mod journal;
pub mod keys;
pub mod note;
pub mod paths;
pub mod sit;
pub mod store;
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test --test darkroom && cargo build --no-default-features`
Expected: PASS, 8 tests; the build without the `audio` feature also succeeds.

- [ ] **Step 5: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add src tests/darkroom.rs
git commit -m "Add the Darkroom screen, key reader, and audio bell

During the sit the terminal is dark paper and one faint dot that
brightens with each heartbeat; text appears only before the bell, on
request, and for the note. The bell is a synthesized bowl, so pulse
ships no audio assets.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Bluetooth and the `sit` and `devices` commands

**Files:**
- Create: `src/help.rs`, `src/ble.rs`, `src/commands.rs`
- Modify: `src/lib.rs`, `src/main.rs`
- Test: `tests/help.rs`, `tests/commands.rs`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `pulse::help::{NO_ADAPTER, POWERED_OFF, terminal_app(Option<&str>) -> &'static str, permission_denied(&str) -> String, not_found(Option<&str>) -> String, not_a_heart_rate_strap(&str) -> String, backend(os: &str, detail: &str) -> String}`.
  - `pulse::ble::{BleError, SCAN_TIMEOUT, scan(Duration) -> Result<Vec<String>, BleError>, connect(wanted: Option<&str>) -> Result<DeviceLink, BleError>, pick_index(names: &[&str], wanted: Option<&str>) -> Option<usize>}`.
  - `pulse::commands::{sit(SitArgs) -> Result<()>, devices() -> Result<()>, Recovery { Recover, Discard, Later }, parse_recovery(&str) -> Recovery, parse_choice(&str, count: usize) -> Option<usize>, parse_yes(&str) -> bool}`.
  - `pulse::run(cli: Cli) -> Result<()>`.

The Bluetooth task subscribes to Heart Rate Measurement (`0x2A37`) and, when present, PMD control (`FB005C81-…`) and data (`FB005C82-…`). It forwards notifications as `DeviceEvent`s, writes PMD commands with response, and on disconnect emits `Disconnected` and retries `connect` every 2 seconds, re-subscribing and emitting `Reconnected` on success. It stops and disconnects when the command channel closes (which `run_sit` does when the sit ends). `ble.rs` can only be exercised against real hardware, so its logic stays thin; the pure pieces (`pick_index`, messages, prompt parsing) are unit tested.

- [ ] **Step 1: Write the failing tests**

**File:** `tests/help.rs`
```rust
use pulse::ble::pick_index;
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
```

**File:** `tests/commands.rs`
```rust
use pulse::commands::{Recovery, parse_choice, parse_recovery, parse_yes};

#[test]
fn recovery_defaults_to_recovering() {
    assert_eq!(parse_recovery(""), Recovery::Recover);
    assert_eq!(parse_recovery("Y"), Recovery::Recover);
    assert_eq!(parse_recovery("d"), Recovery::Discard);
    assert_eq!(parse_recovery("later"), Recovery::Later);
}

#[test]
fn choices_are_one_based_and_bounded() {
    assert_eq!(parse_choice("2", 3), Some(1));
    assert_eq!(parse_choice(" 1 ", 3), Some(0));
    assert_eq!(parse_choice("0", 3), None);
    assert_eq!(parse_choice("4", 3), None);
    assert_eq!(parse_choice("two", 3), None);
}

#[test]
fn yes_is_the_default() {
    assert!(parse_yes(""));
    assert!(parse_yes("yes"));
    assert!(!parse_yes("n"));
}
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `cargo test --test help --test commands`
Expected: FAIL to compile with "unresolved imports `pulse::ble`, `pulse::help`, `pulse::commands`".

- [ ] **Step 3: Implement**

**File:** `src/help.rs`
```rust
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
```

**File:** `src/ble.rs`
```rust
use std::fmt;
use std::time::Duration;

use btleplug::api::bleuuid::uuid_from_u16;
use btleplug::api::{
    Central, CentralEvent, CentralState, Characteristic, Manager as _, Peripheral as _, ScanFilter,
    WriteType,
};
use btleplug::platform::{Adapter, Manager, Peripheral};
use futures::StreamExt;
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::device::{DeviceEvent, DeviceInfo, DeviceLink};
use crate::help;

pub const SCAN_TIMEOUT: Duration = Duration::from_secs(10);
const POLL_EVERY: Duration = Duration::from_millis(250);
const RECONNECT_EVERY: Duration = Duration::from_secs(2);

const HEART_RATE_SERVICE: Uuid = uuid_from_u16(0x180D);
const HEART_RATE_MEASUREMENT: Uuid = uuid_from_u16(0x2A37);
const FIRMWARE_REVISION: Uuid = uuid_from_u16(0x2A26);
const PMD_CONTROL: Uuid = Uuid::from_u128(0xFB005C81_02E7_F387_1CAD_8ACD2D8DF0C8);
const PMD_DATA: Uuid = Uuid::from_u128(0xFB005C82_02E7_F387_1CAD_8ACD2D8DF0C8);
const PREFERRED_PREFIX: &str = "Polar H10";

#[derive(Debug)]
pub enum BleError {
    NoAdapter,
    PoweredOff,
    PermissionDenied { terminal: &'static str },
    NotFound { wanted: Option<String> },
    NotAHeartRateStrap(String),
    Backend(btleplug::Error),
}

impl fmt::Display for BleError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            BleError::NoAdapter => f.write_str(help::NO_ADAPTER),
            BleError::PoweredOff => f.write_str(help::POWERED_OFF),
            BleError::PermissionDenied { terminal } => {
                f.write_str(&help::permission_denied(terminal))
            }
            BleError::NotFound { wanted } => f.write_str(&help::not_found(wanted.as_deref())),
            BleError::NotAHeartRateStrap(name) => f.write_str(&help::not_a_heart_rate_strap(name)),
            BleError::Backend(err) => {
                f.write_str(&help::backend(std::env::consts::OS, &err.to_string()))
            }
        }
    }
}

impl std::error::Error for BleError {}

fn classify(err: btleplug::Error) -> BleError {
    match err {
        btleplug::Error::PermissionDenied => BleError::PermissionDenied {
            terminal: help::terminal_app(std::env::var("TERM_PROGRAM").ok().as_deref()),
        },
        other => BleError::Backend(other),
    }
}

pub fn pick_index(names: &[&str], wanted: Option<&str>) -> Option<usize> {
    match wanted {
        Some(name) => names.iter().position(|n| *n == name),
        None => names
            .iter()
            .position(|n| n.starts_with(PREFERRED_PREFIX))
            .or(if names.is_empty() { None } else { Some(0) }),
    }
}

struct Strap {
    name: String,
    peripheral: Peripheral,
}

struct Chars {
    pmd_control: Option<Characteristic>,
}

async fn adapter() -> Result<Adapter, BleError> {
    let manager = Manager::new().await.map_err(classify)?;
    let adapter = manager
        .adapters()
        .await
        .map_err(classify)?
        .into_iter()
        .next()
        .ok_or(BleError::NoAdapter)?;
    if let Ok(CentralState::PoweredOff) = adapter.adapter_state().await {
        return Err(BleError::PoweredOff);
    }
    Ok(adapter)
}

async fn straps(adapter: &Adapter) -> Result<Vec<Strap>, BleError> {
    let mut found = Vec::new();
    for peripheral in adapter.peripherals().await.map_err(classify)? {
        let Ok(Some(properties)) = peripheral.properties().await else {
            continue;
        };
        let Some(name) = properties.local_name else {
            continue;
        };
        if properties.services.contains(&HEART_RATE_SERVICE) || name.starts_with("Polar") {
            found.push(Strap { name, peripheral });
        }
    }
    Ok(found)
}

pub async fn scan(timeout: Duration) -> Result<Vec<String>, BleError> {
    let adapter = adapter().await?;
    adapter
        .start_scan(ScanFilter {
            services: vec![HEART_RATE_SERVICE],
        })
        .await
        .map_err(classify)?;
    tokio::time::sleep(timeout).await;
    let mut names: Vec<String> = straps(&adapter)
        .await?
        .into_iter()
        .map(|s| s.name)
        .collect();
    adapter.stop_scan().await.map_err(classify)?;
    names.sort();
    names.dedup();
    Ok(names)
}

async fn find(adapter: &Adapter, wanted: Option<&str>) -> Result<Strap, BleError> {
    adapter
        .start_scan(ScanFilter {
            services: vec![HEART_RATE_SERVICE],
        })
        .await
        .map_err(classify)?;
    let deadline = tokio::time::Instant::now() + SCAN_TIMEOUT;
    let found = loop {
        let mut candidates = straps(adapter).await?;
        let names: Vec<&str> = candidates.iter().map(|s| s.name.as_str()).collect();
        if let Some(index) = pick_index(&names, wanted) {
            break Some(candidates.swap_remove(index));
        }
        if tokio::time::Instant::now() >= deadline {
            break None;
        }
        tokio::time::sleep(POLL_EVERY).await;
    };
    adapter.stop_scan().await.map_err(classify)?;
    found.ok_or_else(|| BleError::NotFound {
        wanted: wanted.map(str::to_string),
    })
}

async fn subscribe(peripheral: &Peripheral, name: &str) -> Result<Chars, BleError> {
    peripheral.discover_services().await.map_err(classify)?;
    let all = peripheral.characteristics();
    let find = |uuid: Uuid| all.iter().find(|c| c.uuid == uuid).cloned();
    let heart_rate = find(HEART_RATE_MEASUREMENT)
        .ok_or_else(|| BleError::NotAHeartRateStrap(name.to_string()))?;
    peripheral.subscribe(&heart_rate).await.map_err(classify)?;
    let pmd = match (find(PMD_CONTROL), find(PMD_DATA)) {
        (Some(control), Some(data)) => {
            peripheral.subscribe(&control).await.map_err(classify)?;
            peripheral.subscribe(&data).await.map_err(classify)?;
            Some(control)
        }
        _ => None,
    };
    Ok(Chars { pmd_control: pmd })
}

async fn read_firmware(peripheral: &Peripheral) -> Option<String> {
    let characteristic = peripheral
        .characteristics()
        .into_iter()
        .find(|c| c.uuid == FIRMWARE_REVISION)?;
    let bytes = peripheral.read(&characteristic).await.ok()?;
    let text = String::from_utf8(bytes).ok()?;
    let trimmed = text.trim_end_matches('\0').trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

pub async fn connect(wanted: Option<&str>) -> Result<DeviceLink, BleError> {
    let adapter = adapter().await?;
    let strap = find(&adapter, wanted).await?;
    strap.peripheral.connect().await.map_err(classify)?;
    let chars = subscribe(&strap.peripheral, &strap.name).await?;
    let info = DeviceInfo {
        name: strap.name.clone(),
        has_pmd: chars.pmd_control.is_some(),
        firmware: read_firmware(&strap.peripheral).await,
    };
    let (event_tx, event_rx) = mpsc::channel(256);
    let (command_tx, command_rx) = mpsc::channel(8);
    tokio::spawn(pump(adapter, strap, chars, event_tx, command_rx));
    Ok(DeviceLink {
        info,
        events: event_rx,
        commands: command_tx,
    })
}

async fn pump(
    adapter: Adapter,
    strap: Strap,
    mut chars: Chars,
    events: mpsc::Sender<DeviceEvent>,
    mut commands: mpsc::Receiver<Vec<u8>>,
) {
    let peripheral = strap.peripheral;
    let streams = (peripheral.notifications().await, adapter.events().await);
    let (Ok(mut notifications), Ok(mut central_events)) = streams else {
        let _ = events
            .send(DeviceEvent::Problem(
                "couldn't listen to the strap".to_string(),
            ))
            .await;
        let _ = events.send(DeviceEvent::Disconnected).await;
        return;
    };
    let id = peripheral.id();
    let mut connected = true;
    let mut retry = tokio::time::interval(RECONNECT_EVERY);

    loop {
        tokio::select! {
            Some(notification) = notifications.next() => {
                let event = if notification.uuid == HEART_RATE_MEASUREMENT {
                    DeviceEvent::HeartRate(notification.value)
                } else if notification.uuid == PMD_CONTROL {
                    DeviceEvent::PmdControl(notification.value)
                } else if notification.uuid == PMD_DATA {
                    DeviceEvent::PmdData(notification.value)
                } else {
                    continue;
                };
                if events.send(event).await.is_err() {
                    break;
                }
            }
            command = commands.recv() => {
                let Some(bytes) = command else { break };
                let Some(control) = chars.pmd_control.as_ref() else { continue };
                if let Err(err) = peripheral.write(control, &bytes, WriteType::WithResponse).await {
                    let problem = DeviceEvent::Problem(format!("couldn't write to the strap: {err}"));
                    if events.send(problem).await.is_err() {
                        break;
                    }
                }
            }
            Some(event) = central_events.next() => {
                if let CentralEvent::DeviceDisconnected(gone) = event
                    && gone == id
                    && connected
                {
                    connected = false;
                    if events.send(DeviceEvent::Disconnected).await.is_err() {
                        break;
                    }
                }
            }
            _ = retry.tick(), if !connected => {
                if peripheral.connect().await.is_ok()
                    && let Ok(fresh) = subscribe(&peripheral, &strap.name).await
                {
                    chars = fresh;
                    connected = true;
                    if events.send(DeviceEvent::Reconnected).await.is_err() {
                        break;
                    }
                }
            }
        }
    }
    let _ = peripheral.disconnect().await;
}
```

**File:** `src/commands.rs`
```rust
use std::fs;
use std::io::{self, Write};

use anyhow::{Context, Result, bail};
use chrono::SecondsFormat;
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::bell::{Bell, SilentBell};
use crate::ble;
use crate::cli::{BellMode, SitArgs};
use crate::config::{load_config, load_state, resolve_sit, save_state};
use crate::darkroom::{DarkroomView, TerminalGuard};
use crate::diagnostics::Diagnostics;
use crate::help;
use crate::journal;
use crate::keys;
use crate::paths::Layout;
use crate::sit::{SitOutcome, SitSetup, run_sit};
use crate::store;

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
    let layout = Layout::system()?;
    let config = load_config(&layout.config_file)?;
    let mut state = load_state(&layout.state_file)?;
    let settings = resolve_sit(&args, &config, &state)?;
    recover_unfinished(&layout)?;

    let id = Uuid::new_v4().to_string();
    let mut diag = Diagnostics::open(&layout, &id, args.verbose, args.raw_log)?;
    println!(
        "looking for {}…",
        state.device.as_deref().unwrap_or("your heart rate strap")
    );
    let link = ble::connect(state.device.as_deref()).await?;
    if state.device.as_deref() != Some(link.info.name.as_str()) {
        state.device = Some(link.info.name.clone());
        save_state(&layout.state_file, &state)?;
    }
    let bell = make_bell(settings.bell);
    let setup = SitSetup {
        id,
        settings,
        journal_dir: layout.journal.clone(),
        clock: now_rfc3339,
    };

    let (outcome, key_task) = {
        let _terminal = TerminalGuard::enter().context("couldn't take over the terminal")?;
        let (keys, key_task) = keys::spawn();
        let mut view = DarkroomView::new();
        let outcome = run_sit(&setup, link, keys, &mut view, bell.as_ref(), &mut diag).await;
        (outcome, key_task)
    };
    report_key_task(key_task).await;
    for failure in diag.finish() {
        eprintln!("pulse: {failure}");
    }

    match outcome? {
        SitOutcome::Quit => println!("no sit recorded."),
        SitOutcome::Saved {
            journal,
            ended_at,
            note,
        } => {
            let saved = store::finalize(&journal, &layout.sits, Some(ended_at), note)?;
            state.last_practice = Some(setup.settings.practice.clone());
            save_state(&layout.state_file, &state)?;
            println!("saved {}", saved.display());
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
    state.device = Some(names[chosen].clone());
    save_state(&layout.state_file, &state)?;
    println!("pulse will use {} from now on.", names[chosen]);
    Ok(())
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
        let prompt = format!(
            "found an unfinished {} sit from {}. recover it? [Y]es / [d]iscard / [l]ater: ",
            header.practice, header.started_at
        );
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

fn now_rfc3339() -> String {
    chrono::Local::now().to_rfc3339_opts(SecondsFormat::Secs, false)
}
```

**File:** `src/lib.rs`
```rust
#[cfg(feature = "audio")]
pub mod audio;
pub mod beat;
pub mod bell;
pub mod ble;
pub mod cli;
pub mod commands;
pub mod config;
pub mod darkroom;
pub mod device;
pub mod diagnostics;
pub mod help;
pub mod journal;
pub mod keys;
pub mod note;
pub mod paths;
pub mod sit;
pub mod store;

pub async fn run(cli: cli::Cli) -> anyhow::Result<()> {
    match cli.command {
        cli::Command::Sit(args) => commands::sit(args).await,
        cli::Command::Devices => commands::devices().await,
    }
}
```

**File:** `src/main.rs`
```rust
use clap::Parser;

#[tokio::main]
async fn main() {
    let cli = pulse::cli::Cli::parse();
    if let Err(err) = pulse::run(cli).await {
        eprintln!("pulse: {err:#}");
        std::process::exit(1);
    }
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test --workspace`
Expected: PASS, every test in the workspace.

- [ ] **Step 5: Verify with the real strap**

These steps need the H10 and can't run in CI. Do each one and note the result in the commit message.

1. `cargo run -- --help` lists `sit` and `devices`; `cargo run -- sit --help` shows `--practice`, `--minutes`, `--scene`, `--bell`, `--verbose` and not `--raw-log`.
2. With Bluetooth off: `cargo run -- devices` prints "Bluetooth is off…" and exits 1.
3. On macOS, if the terminal app lacks Bluetooth permission, `cargo run -- devices` names the terminal app and the settings path. Grant it and continue.
4. Strap on and damp: `cargo run -- devices` lists it and remembers it; `~/.local/share/pulse/state.toml` contains `device = "Polar H10 …"`.
5. `cargo run -- sit --minutes 2 --practice breath --verbose`: "listening for your heart…" then the arrival line `breath · 2 min`, Enter rings the bowl, the dot beats with your heart, `t` shows the time, the closing bell rings at 2:00, the note prompt appears, and `saved …/sits/YYYY-MM-DD_HHMM_breath.pulse.json` prints.
6. Open the saved file: it has `heartRate` samples about once a second, `ecg.frames`, `accelerometer.frames`, and `bell` / `closing-bell` events. If `accelerometer.frames` is empty and the log in `~/.local/share/pulse/logs/` says "compressed PMD frame for measurement 2", stop and report: the H10 sends compressed accelerometer frames, and a task to decode Polar's delta frames (online measurement doc §4.3.2) must come before Task 12.
7. Start `cargo run -- sit`, press Enter, then close the terminal window. Open a new one and run `cargo run -- sit`: it offers to recover the sit; answer `y` and check the recovered file.
8. Take the strap off mid-sit for 20 seconds and put it back: the saved file has `contact-lost` and `contact-restored` events and the screen never showed a message.
9. Mid-sit, turn the Mac's Bluetooth off for 10 seconds (or walk out of range) and back on: the saved file has `disconnected` then `reconnected` events, `heartRate` samples continue after `reconnected`, and with `--verbose` the log shows any failed reconnect attempts.

- [ ] **Step 6: Commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add src tests/help.rs tests/commands.rs
git commit -m "Connect to the strap and wire up pulse sit and pulse devices

btleplug moves bytes between the strap and the sit driver, reconnects
quietly after a drop, and every pre-sit failure (Bluetooth off, missing
macOS permission, strap not found) explains exactly what to do.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Real H10 packets as a test fixture

**Files:**
- Create: `crates/pulse-core/tests/fixtures/h10-raw.jsonl` (captured, not hand-written)
- Test: `crates/pulse-core/tests/h10_fixture.rs`
- Modify: `IMPLEMENTATION_PLAN.md`

**Interfaces:**
- Consumes: `hr::decode`, `decode_control_response`, `decode_data` (Tasks 1–3); the raw log format (Task 8).
- Produces: a committed fixture of real H10 packets that later stages (analysis, web transport) replay.

The fixture holds about 20 seconds of the author's real heart data. It goes into a public repository. **Ask the author before committing it.** If they decline, record the fixture from someone who agrees, or keep it out of git and skip this task's commit.

- [ ] **Step 1: Write the fixture test**

**File:** `crates/pulse-core/tests/h10_fixture.rs`
```rust
use pulse_core::frame::{DataFrame, decode_data};
use pulse_core::hr;
use pulse_core::pmd::decode_control_response;
use serde::Deserialize;

#[derive(Deserialize)]
struct RawLine {
    source: String,
    hex: String,
}

fn from_hex(hex: &str) -> Vec<u8> {
    (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).expect("fixture hex is valid"))
        .collect()
}

#[test]
fn every_captured_h10_packet_decodes_to_plausible_values() {
    let text = include_str!("fixtures/h10-raw.jsonl");
    let (mut heart, mut ecg, mut acc) = (0, 0, 0);
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let raw: RawLine = serde_json::from_str(line).unwrap();
        let bytes = from_hex(&raw.hex);
        match raw.source.as_str() {
            "hr" => {
                let m = hr::decode(&bytes).unwrap();
                assert!((30..=220).contains(&m.bpm), "bpm {} out of range", m.bpm);
                for rr in m.rr_ms() {
                    assert!((250.0..=2000.0).contains(&rr), "rr {rr} out of range");
                }
                heart += 1;
            }
            "pmd-control" => {
                decode_control_response(&bytes).unwrap();
            }
            "pmd-data" => match decode_data(&bytes).unwrap() {
                DataFrame::Ecg { samples, .. } => {
                    assert!(samples.iter().all(|s| s.abs() <= 20_000));
                    ecg += 1;
                }
                DataFrame::Acc { xyz, .. } => {
                    assert_eq!(xyz.len() % 3, 0);
                    assert!(xyz.iter().all(|v| v.abs() <= 2_100));
                    acc += 1;
                }
                DataFrame::Other { measurement } => panic!("unexpected measurement {measurement}"),
            },
            other => panic!("unknown source {other}"),
        }
    }
    assert!(
        heart >= 10 && ecg >= 10 && acc >= 10,
        "the fixture needs at least 10 packets of each kind, got hr={heart} ecg={ecg} acc={acc}"
    );
}
```

- [ ] **Step 2: Run it to see it fail**

Run: `cargo test -p pilgrim-pulse-core --test h10_fixture`
Expected: FAIL to compile with "couldn't read `…/tests/fixtures/h10-raw.jsonl`".

- [ ] **Step 3: Capture the fixture from the real strap**

```bash
cargo run -- sit --raw-log --minutes 1 --practice breath --bell off
RAW=$(ls -t ~/.local/share/pulse/raw/*.jsonl | head -1)
mkdir -p crates/pulse-core/tests/fixtures
{
  grep '"source":"hr"' "$RAW" | head -20
  grep '"source":"pmd-control"' "$RAW"
  grep '"source":"pmd-data","hex":"00' "$RAW" | head -20
  grep '"source":"pmd-data","hex":"02' "$RAW" | head -20
} > crates/pulse-core/tests/fixtures/h10-raw.jsonl
wc -l crates/pulse-core/tests/fixtures/h10-raw.jsonl
```

Expected: at least 60 lines.

- [ ] **Step 4: Run the test to see it pass**

Run: `cargo test -p pilgrim-pulse-core --test h10_fixture`
Expected: PASS. If it fails with `CompressedFrame { measurement: 2 }`, stop and report as in Task 11 Step 5.6.

- [ ] **Step 5: Mark Stage 1 complete**

In `IMPLEMENTATION_PLAN.md`, change Stage 1's `**Status**: Not Started` to `**Status**: Complete`.

- [ ] **Step 6: Commit (only with the author's consent to publish the fixture)**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
git add crates/pulse-core/tests IMPLEMENTATION_PLAN.md
git commit -m "Pin the decoders to real H10 packets

A short capture from a real strap now runs in CI, so any decoder change
that would misread actual hardware fails before it ships.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
