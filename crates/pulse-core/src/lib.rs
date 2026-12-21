//! The pure core of pulse. Nothing here touches files, clocks, the environment,
//! or Bluetooth, so it compiles for both the native CLI and wasm32.

pub mod analysis;
pub mod beat;
pub mod closely;
pub mod draw;
pub mod error;
pub mod exposure;
pub mod frame;
pub mod history;
pub mod hr;
pub mod journal;
pub mod live;
pub mod palette;
pub mod pmd;
pub mod raster;
pub mod reading;
pub mod scene;
pub mod seal;
pub mod session;
pub mod sim;
pub mod sit;
pub mod svg;
