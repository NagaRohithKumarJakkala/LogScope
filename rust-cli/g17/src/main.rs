mod dashboard;
mod tester;
mod doctor;
mod templates;
mod wizard;
mod validator;
mod cli;
mod config;
mod generator;
mod plugins;
mod runtime;

use clap::Parser;
use cli::{Cli, Commands};
use std::{env, path::PathBuf};

fn normalize_working_directory() -> anyhow::Result<()> {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let cwd = env::current_dir()?;

    let from_target_debug = cwd.starts_with(manifest_dir.join("target").join("debug"));
    let from_target_release = cwd.starts_with(manifest_dir.join("target").join("release"));

    if from_target_debug || from_target_release {
        env::set_current_dir(&manifest_dir)?;
        println!("Using project directory: {}", manifest_dir.display());
    }

    Ok(())
}

fn main() -> anyhow::Result<()> {
    normalize_working_directory()?;

    let cli = Cli::parse();

    match cli.command {
        Commands::Init => {
            config::create_default_config()?;
            println!("Created g17.yaml");
        }

        Commands::Generate => {
            let cfg = config::load_config("g17.yaml")?;
            validator::validate(&cfg)?;
            generator::generate_vector_config(&cfg)?;
            generator::generate_docker_compose(&cfg)?;
            generator::generate_env(&cfg)?;
            println!("Generated configs");
        }

        Commands::Up => {
            runtime::up()?;
        }

        Commands::Down => {
            runtime::down()?;
        }

        Commands::Logs => {
            runtime::logs()?;
        }

        Commands::Validate => {
            let cfg = config::load_config("g17.yaml")?;
            println!("Config is valid:\n{:#?}", cfg);
        }
        Commands::Add { source_type } => {
            config::add_source("g17.yaml", &source_type)?;
        }
        Commands::Detect => {
            config::detect_sources("g17.yaml")?;
        }
        Commands::Wizard => {
            wizard::run()?;
        }
        Commands::Template { name } => {
            templates::apply(&name)?;
        }
        Commands::ListTemplates => {
            templates::list();
        }
        Commands::Doctor => {
            doctor::run()?;
        }
        Commands::Test => {
            tester::run()?;
        }
        Commands::Tail => {
            runtime::tail()?;
        }
        Commands::Dashboard => {
            dashboard::run()?;
        }
    }

    Ok(())
}
