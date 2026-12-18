use std::path::PathBuf;

use clap::Parser;
use pulse::cli::{Cli, Command};

#[test]
fn export_takes_an_optional_sit_and_destination() {
    let Command::Export(all) = Cli::try_parse_from(["pulse", "export"]).unwrap().command else {
        panic!("export");
    };
    assert_eq!((all.sit, all.to, all.simulated), (None, None, false));
    let Command::Export(one) =
        Cli::try_parse_from(["pulse", "export", "last", "--to", "/tmp/out", "--simulated"])
            .unwrap()
            .command
    else {
        panic!("export");
    };
    assert_eq!(one.sit.as_deref(), Some("last"));
    assert_eq!(one.to, Some(PathBuf::from("/tmp/out")));
    assert!(one.simulated);
}

#[test]
fn import_takes_one_or_more_files() {
    let Command::Import(args) =
        Cli::try_parse_from(["pulse", "import", "a.zip", "b.pulse.json", "--simulated"])
            .unwrap()
            .command
    else {
        panic!("import");
    };
    assert_eq!(
        args.files,
        [PathBuf::from("a.zip"), PathBuf::from("b.pulse.json")]
    );
    assert!(args.simulated);
    assert!(Cli::try_parse_from(["pulse", "import"]).is_err());
}
