//! Writes three short simulated sits into `<folder>/sits` and a zip of them
//! made by `pulse export` as `<folder>/cli-export.zip`, for the zip fixtures
//! that `web/scripts/make-zip-fixtures.sh` remakes.

use std::fs;
use std::path::PathBuf;

use pulse::export::export_all;
use pulse_core::session::file_name;
use pulse_core::sim::simulated_session;

const SITS: [(u64, f64, &str, &str); 3] = [
    (3, 20.0, "2026-12-15T05:30:00+09:00", "metta"),
    (11, 40.0, "2026-12-16T21:10:00+09:00", "breath"),
    (7, 30.0, "2026-12-17T06:40:00+09:00", "zazen"),
];

fn main() {
    let folder = PathBuf::from(std::env::args().nth(1).expect("a folder to write into"));
    let sits = folder.join("sits");
    fs::create_dir_all(&sits).expect("couldn't create the sits folder");
    for (seed, secs, start, practice) in SITS {
        let session = simulated_session(seed, secs, start, start, practice);
        let name = file_name(start, practice).expect("a well-formed start time");
        let bytes = session.to_json().expect("a session serializes");
        fs::write(sits.join(name), bytes).expect("couldn't write a sit");
    }
    export_all(&sits, &folder.join("cli-export.zip")).expect("couldn't export the sits");
}
