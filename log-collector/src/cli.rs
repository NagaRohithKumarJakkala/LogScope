use clap::{Parser, Subcommand, ValueEnum};
use std::path::PathBuf;

#[derive(Parser)]
#[command(name = "g17")]
#[command(about = "Universal log pipeline CLI")]
pub struct Cli {
    #[arg(long, global = true, value_name = "DIR", help = "Run the command in this project directory instead of the current one")]
    pub project_dir: Option<PathBuf>,

    #[command(subcommand)]
    pub command: Commands,
}

#[derive(Subcommand)]
pub enum Commands {
    Init,
    Generate,
    Up,
    Down,
    Logs,
    Validate,
    Add { source_type: SourceType },
    Detect,
    Wizard,
    Template {
    name: String,
    },
    ListTemplates,
    Doctor,
    Test,
    Tail,
    Dashboard,
}

#[derive(Clone, ValueEnum, Debug)]
pub enum SourceType {
    #[value(alias = "otel", help = "OTel receiver")]
    Otel,
    #[value(alias = "syslog", help = "Syslog receiver")]
    Syslog,
    #[value(alias = "file", help = "Filesystem file")]
    File,
}

// ============================================================================
// TESTS
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_cli_init_command_parsing() {
        let args = vec!["g17", "init"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse init command");

        assert!(cli.project_dir.is_none());
        match cli.command {
            Commands::Init => {},
            _ => panic!("Expected Init command"),
        }
    }

    #[test]
    fn test_cli_generate_command_parsing() {
        let args = vec!["g17", "generate"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse generate command");

        assert!(cli.project_dir.is_none());
        match cli.command {
            Commands::Generate => {},
            _ => panic!("Expected Generate command"),
        }
    }

    #[test]
    fn test_cli_project_dir_flag_parsing() {
        let args = vec!["g17", "--project-dir", "/tmp/my-project", "generate"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse project dir flag");

        assert_eq!(cli.project_dir.as_deref(), Some(std::path::Path::new("/tmp/my-project")));
        match cli.command {
            Commands::Generate => {},
            _ => panic!("Expected Generate command"),
        }
    }

    #[test]
    fn test_cli_up_command_parsing() {
        let args = vec!["g17", "up"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse up command");

        match cli.command {
            Commands::Up => {},
            _ => panic!("Expected Up command"),
        }
    }

    #[test]
    fn test_cli_down_command_parsing() {
        let args = vec!["g17", "down"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse down command");

        match cli.command {
            Commands::Down => {},
            _ => panic!("Expected Down command"),
        }
    }

    #[test]
    fn test_cli_logs_command_parsing() {
        let args = vec!["g17", "logs"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse logs command");

        match cli.command {
            Commands::Logs => {},
            _ => panic!("Expected Logs command"),
        }
    }

    #[test]
    fn test_cli_validate_command_parsing() {
        let args = vec!["g17", "validate"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse validate command");

        match cli.command {
            Commands::Validate => {},
            _ => panic!("Expected Validate command"),
        }
    }

    #[test]
    fn test_cli_add_command_parsing() {
        let args = vec!["g17", "add", "otel"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse add command");

        match cli.command {
            Commands::Add { source_type } => {
                assert!(matches!(source_type, SourceType::Otel));
            },
            _ => panic!("Expected Add command"),
        }
    }

    #[test]
    fn test_cli_add_command_nginx() {
        let args = vec!["g17", "add", "file"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse add command");

        match cli.command {
            Commands::Add { source_type } => {
                assert!(matches!(source_type, SourceType::File));
            },
            _ => panic!("Expected Add command"),
        }
    }

    #[test]
    fn test_cli_detect_command_parsing() {
        let args = vec!["g17", "detect"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse detect command");

        match cli.command {
            Commands::Detect => {},
            _ => panic!("Expected Detect command"),
        }
    }

    #[test]
    fn test_cli_wizard_command_parsing() {
        let args = vec!["g17", "wizard"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse wizard command");

        match cli.command {
            Commands::Wizard => {},
            _ => panic!("Expected Wizard command"),
        }
    }

    #[test]
    fn test_cli_template_command_parsing() {
        let args = vec!["g17", "template", "basic"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse template command");

        match cli.command {
            Commands::Template { name } => {
                assert_eq!(name, "basic");
            },
            _ => panic!("Expected Template command"),
        }
    }

    #[test]
    fn test_cli_list_templates_command_parsing() {
        let args = vec!["g17", "list-templates"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse list-templates command");

        match cli.command {
            Commands::ListTemplates => {},
            _ => panic!("Expected ListTemplates command"),
        }
    }

    #[test]
    fn test_cli_doctor_command_parsing() {
        let args = vec!["g17", "doctor"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse doctor command");

        match cli.command {
            Commands::Doctor => {},
            _ => panic!("Expected Doctor command"),
        }
    }

    #[test]
    fn test_cli_test_command_parsing() {
        let args = vec!["g17", "test"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse test command");

        match cli.command {
            Commands::Test => {},
            _ => panic!("Expected Test command"),
        }
    }

    #[test]
    fn test_cli_tail_command_parsing() {
        let args = vec!["g17", "tail"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse tail command");

        match cli.command {
            Commands::Tail => {},
            _ => panic!("Expected Tail command"),
        }
    }

    #[test]
    fn test_cli_dashboard_command_parsing() {
        let args = vec!["g17", "dashboard"];
        let cli = Cli::try_parse_from(args).expect("Failed to parse dashboard command");

        match cli.command {
            Commands::Dashboard => {},
            _ => panic!("Expected Dashboard command"),
        }
    }

    #[test]
    fn test_cli_invalid_command_fails() {
        let args = vec!["g17", "invalid"];
        let result = Cli::try_parse_from(args);

        assert!(result.is_err(), "Invalid command should fail parsing");
    }

    #[test]
    fn test_cli_missing_argument_for_add_fails() {
        let args = vec!["g17", "add"];
        let result = Cli::try_parse_from(args);

        assert!(result.is_err(), "Add command without source_type should fail");
    }

    #[test]
    fn test_cli_missing_argument_for_template_fails() {
        let args = vec!["g17", "template"];
        let result = Cli::try_parse_from(args);

        assert!(result.is_err(), "Template command without name should fail");
    }

    #[test]
    fn test_all_commands_can_be_parsed() {
        let commands = vec![
            vec!["g17", "init"],
            vec!["g17", "generate"],
            vec!["g17", "up"],
            vec!["g17", "down"],
            vec!["g17", "logs"],
            vec!["g17", "validate"],
            vec!["g17", "add", "file"],
            vec!["g17", "detect"],
            vec!["g17", "wizard"],
            vec!["g17", "template", "test"],
            vec!["g17", "list-templates"],
            vec!["g17", "doctor"],
            vec!["g17", "test"],
            vec!["g17", "tail"],
            vec!["g17", "dashboard"],
        ];

        for cmd in commands {
            let result = Cli::try_parse_from(cmd.clone());
            assert!(result.is_ok(), "Failed to parse command: {:?}", cmd);
        }
    }
}
