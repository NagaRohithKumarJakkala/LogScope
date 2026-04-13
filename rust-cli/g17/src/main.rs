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

fn main() -> anyhow::Result<()> {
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
