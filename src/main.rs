use clap::Parser;

#[tokio::main]
async fn main() {
    let cli = pulse::cli::Cli::parse();
    if let Err(err) = pulse::run(cli).await {
        eprintln!("pulse: {err:#}");
        std::process::exit(1);
    }
}
