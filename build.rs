//! Release builds embed the dashboard from web/dist (debug builds read it from
//! disk as they run), so a release build reruns whenever web/dist changes:
//! building the web app and then pulse picks up the new dashboard.
fn main() {
    if std::env::var("PROFILE").as_deref() == Ok("release") {
        println!("cargo:rerun-if-changed=web/dist");
    } else {
        println!("cargo:rerun-if-changed=build.rs");
    }
}
