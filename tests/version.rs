//! pulse has one version: the crates and the web app agree, so a release tag
//! can name them all.

#[test]
fn the_crates_and_the_web_app_share_one_version() {
    let web: serde_json::Value = serde_json::from_str(include_str!("../web/package.json")).unwrap();
    let core: toml::Table =
        toml::from_str(include_str!("../crates/pulse-core/Cargo.toml")).unwrap();
    let manifest: toml::Table = toml::from_str(include_str!("../Cargo.toml")).unwrap();
    let pulse = Some(env!("CARGO_PKG_VERSION"));
    let found = (
        web["version"].as_str(),
        core["package"]["version"].as_str(),
        manifest["dependencies"]["pilgrim-pulse-core"]["version"].as_str(),
    );
    assert_eq!(found, (pulse, pulse, pulse));
}
