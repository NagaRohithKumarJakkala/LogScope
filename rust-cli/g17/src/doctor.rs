use anyhow::Result;
use std::process::Command;
use std::path::Path;
use std::fs;

pub fn run() -> Result<()> {
    println!("g17 Doctor\n");

    check_docker();
    check_files();
    check_config();
    let running = check_container();
    check_generated_vector_contract();

    if running {
        check_recent_vector_errors();
    }

    println!("\nDoctor check complete.");

    Ok(())
}

//////////////////////////////////////////////////////////
// CHECK DOCKER
//////////////////////////////////////////////////////////

fn check_docker() {
    print_check("Docker installed", Command::new("docker").arg("--version").output().is_ok());
    print_check("Docker running", Command::new("docker").arg("ps").output().is_ok());
}

//////////////////////////////////////////////////////////
// CHECK FILES
//////////////////////////////////////////////////////////

fn check_files() {
    print_check("g17.yaml exists", Path::new("g17.yaml").exists());
    print_check("vector.toml exists", Path::new("vector.toml").exists());
}

//////////////////////////////////////////////////////////
// CHECK CONFIG
//////////////////////////////////////////////////////////

fn check_config() {
    match crate::config::load_config("g17.yaml") {
        Ok(cfg) => {
            print_check("Config load", true);

            match crate::validator::validate(&cfg) {
                Ok(_) => print_check("Config validation", true),
                Err(e) => {
                    print_check("Config validation", false);
                    println!("  Error: {}", e);
                }
            }

            let has_placeholder_sink = cfg
                .sinks
                .iter()
                .any(|sink| sink.endpoint.contains("otel-collector"));

            print_check("No placeholder sink endpoints", !has_placeholder_sink);
            if has_placeholder_sink {
                println!("  Hint: replace otel-collector endpoint or remove sink for local console-only testing.");
            }
        }
        Err(e) => {
            print_check("Config load", false);
            println!("  Error: {}", e);
        }
    }
}

//////////////////////////////////////////////////////////
// CHECK CONTAINER
//////////////////////////////////////////////////////////

fn check_container() -> bool {
    let output = Command::new("docker")
        .args(["compose", "ps", "--services", "--status", "running"])
        .output();

    if let Ok(out) = output {
        let text = String::from_utf8_lossy(&out.stdout);

        let running = text.lines().any(|line| line.trim() == "vector");

        print_check("Vector service running", running);
        running
    } else {
        print_check("Vector service running", false);
        false
    }
}

fn check_generated_vector_contract() {
    let content = fs::read_to_string("vector.toml");

    if let Ok(text) = content {
        let has_otel_source = text.contains("[sources.otlp]");
        let has_test_source = text.contains("[sources.g17_test_http]");
        let has_console_sink = text.contains("[sinks.console_output]") || text.contains("[sinks.console_debug]");
        let has_legacy_message_gate = text.contains("if !exists(.message) || .message == \"\"");

        print_check("vector.toml has OTLP source", has_otel_source);
        print_check("vector.toml has test HTTP source", has_test_source);
        print_check("vector.toml has console sink", has_console_sink);
        print_check("OTLP filter avoids message-only drop", !has_legacy_message_gate);

        if has_legacy_message_gate {
            println!("  Hint: run 'g17 generate' to refresh vector.toml with updated OTLP filters.");
        }
    } else {
        print_check("vector.toml has OTLP source", false);
        print_check("vector.toml has test HTTP source", false);
        print_check("vector.toml has console sink", false);
        print_check("OTLP filter avoids message-only drop", false);
    }
}

fn check_recent_vector_errors() {
    let output = Command::new("docker")
        .args(["compose", "logs", "--tail", "120", "vector"])
        .output();

    if let Ok(out) = output {
        let logs = String::from_utf8_lossy(&out.stdout);
        let has_errors = logs.contains("Retries exhausted")
            || logs.contains("Service call failed")
            || logs.contains("error_type=\"request_failed\"")
            || logs.contains("vector::internal_events::http_client: HTTP error.")
            || logs.contains("failed to set up container networking")
            || logs.contains("Address already in use");

        print_check("Vector recent logs look healthy", !has_errors);

        if has_errors {
            println!("  Hint: inspect 'docker compose logs --tail 120 vector' for startup or sink errors.");
        }
    } else {
        print_check("Vector recent logs look healthy", false);
    }
}

//////////////////////////////////////////////////////////
// HELPER
//////////////////////////////////////////////////////////

fn print_check(name: &str, ok: bool) {
    if ok {
        println!("✔ {}", name);
    } else {
        println!("✖ {}", name);
    }
}
