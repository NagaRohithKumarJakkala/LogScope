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
use cli::{Cli, Commands, SourceType};
use std::{env, fs, path::PathBuf};

fn apply_project_directory(project_dir: Option<PathBuf>) -> anyhow::Result<()> {
    if let Some(project_dir) = project_dir {
        fs::create_dir_all(&project_dir)?;
        env::set_current_dir(&project_dir)?;
        println!("Using project directory: {}", project_dir.display());
    }

    Ok(())
}

fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    apply_project_directory(cli.project_dir.clone())?;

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
            generator::generate_tls_assets_script(&cfg)?;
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
            let st = match source_type {
                SourceType::Otel => "otel",
                SourceType::Syslog => "syslog",
                SourceType::File => "file",
            };
            config::add_source("g17.yaml", st)?;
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
