use crate::config::{BufferConfig, Config, Resources, Route, Sink, Source, Transforms};
use crate::generator;
use anyhow::Result;
use dialoguer::{Input, Select, Confirm};
use std::collections::HashSet;
use std::path::Path;
use std::process::Command;

fn detect_used_ports() -> HashSet<u16> {
    let mut used = HashSet::new();

    let output = Command::new("ss").args(["-ltnuH"]).output();
    if let Ok(out) = output {
        let text = String::from_utf8_lossy(&out.stdout);

        for line in text.lines() {
            for part in line.split_whitespace() {
                if let Some((_, p)) = part.rsplit_once(':') {
                    if let Ok(port) = p.parse::<u16>() {
                        used.insert(port);
                    }
                }
            }
        }
    }

    used
}

fn first_available_port(preferred: u16, used: &HashSet<u16>) -> u16 {
    if !used.contains(&preferred) {
        return preferred;
    }

    let mut candidate = preferred.saturating_add(1);
    while candidate < u16::MAX {
        if !used.contains(&candidate) {
            return candidate;
        }
        candidate = candidate.saturating_add(1);
    }

    preferred
}

fn suggest_otel_ports(used: &HashSet<u16>) -> (u16, u16) {
    let grpc = first_available_port(4317, used);
    let mut reserved = HashSet::new();
    reserved.insert(grpc);
    let http = next_available_port(4318, used, &reserved);
    (grpc, http)
}

fn next_available_port(start: u16, used: &HashSet<u16>, reserved: &HashSet<u16>) -> u16 {
    let mut candidate = start;

    while candidate < u16::MAX {
        if !used.contains(&candidate) && !reserved.contains(&candidate) {
            return candidate;
        }
        candidate = candidate.saturating_add(1);
    }

    start
}

fn validate_source_ports_with_prompt<F>(sources: &mut [Source], prompt: F) -> Result<()>
where
    F: Fn(&str, u16, u16) -> Result<bool>,
{
    let used_ports = detect_used_ports();
    let mut reserved_ports = HashSet::new();

    for source in sources.iter_mut() {
        match source {
            Source::OTel {
                grpc_port,
                http_port,
            } => {
                if let Some(current) = grpc_port {
                    let busy = used_ports.contains(current) || reserved_ports.contains(current);
                    if busy {
                        let suggested = next_available_port(current.saturating_add(1), &used_ports, &reserved_ports);
                        let use_suggested = prompt("OTEL gRPC", *current, suggested)?;

                        if use_suggested {
                            *grpc_port = Some(suggested);
                        }
                    }
                }

                if let Some(p) = grpc_port {
                    reserved_ports.insert(*p);
                }

                if let Some(current) = http_port {
                    let busy = used_ports.contains(current) || reserved_ports.contains(current);
                    if busy {
                        let suggested = next_available_port(current.saturating_add(1), &used_ports, &reserved_ports);
                        let use_suggested = prompt("OTEL HTTP", *current, suggested)?;

                        if use_suggested {
                            *http_port = Some(suggested);
                        }
                    }
                }

                if let Some(p) = http_port {
                    reserved_ports.insert(*p);
                }
            }

            Source::Syslog { port } => {
                let busy = used_ports.contains(port) || reserved_ports.contains(port);
                if busy {
                    let suggested = next_available_port(port.saturating_add(1), &used_ports, &reserved_ports);
                    let use_suggested = prompt("Syslog", *port, suggested)?;

                    if use_suggested {
                        *port = suggested;
                    }
                }

                reserved_ports.insert(*port);
            }

            _ => {}
        }
    }

    Ok(())
}

fn validate_source_ports(sources: &mut [Source]) -> Result<()> {
    validate_source_ports_with_prompt(sources, |kind, current, suggested| {
        Confirm::new()
            .with_prompt(format!(
                "{} port {} is in use. Switch to {}?",
                kind, current, suggested
            ))
            .default(true)
            .interact()
            .map_err(Into::into)
    })
}

fn looks_running(process: &str) -> bool {
    let output = Command::new("pgrep").args(["-f", process]).output();

    if let Ok(out) = output {
        !out.stdout.is_empty()
    } else {
        false
    }
}

fn docker_container_exists(keyword: &str) -> bool {
    let output = Command::new("docker")
        .args(["ps", "--format", "{{.Names}}"])
        .output();

    if let Ok(out) = output {
        let keyword = keyword.to_lowercase();
        let list = String::from_utf8_lossy(&out.stdout);
        list.lines()
            .map(|line| line.to_lowercase())
            .any(|name| name.contains(&keyword))
    } else {
        false
    }
}

fn sanitize_project_name(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;

    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if (ch == '-' || ch == '_' || ch.is_ascii_whitespace()) && !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }

    let out = out.trim_matches('-').to_string();
    if out.is_empty() {
        "my-project".to_string()
    } else {
        out
    }
}

fn detect_project_name() -> (String, String) {
    let cwd = std::env::current_dir().ok();

    if let Some(dir) = cwd {
        if let Some(name) = dir.file_name().and_then(|v| v.to_str()) {
            let detected = sanitize_project_name(name);
            let reason = format!("derived from current folder '{}'", name);
            return (detected, reason);
        }
    }

    ("my-project".to_string(), "using fallback default".to_string())
}

pub fn run() -> Result<()> {
    println!("g17 Wizard\n");

    let used_ports = detect_used_ports();
    let (suggested_grpc, suggested_http) = suggest_otel_ports(&used_ports);
    let suggested_syslog = first_available_port(5140, &used_ports);
    println!(
        "Detected port suggestions -> OTEL gRPC: {}, OTEL HTTP: {}, Syslog: {}",
        suggested_grpc, suggested_http, suggested_syslog
    );
    println!();

    let (detected_project, project_reason) = detect_project_name();
    let project: String = Input::new()
        .with_prompt("Project name")
        .default(detected_project)
        .interact_text()?;

    println!("Project set to '{}'. ({})", project, project_reason);

    ////////////////////////////////////////////////////////
    // SOURCES
    ////////////////////////////////////////////////////////

    let mut sources = Vec::new();

    println!("\nSource auto-detection checks process list, Docker containers, and common log folders.");

    if Confirm::new()
        .with_prompt("Add OpenTelemetry source with suggested ports?")
        .default(false)
        .interact()?
    {
        sources.push(Source::OTel {
            grpc_port: Some(suggested_grpc),
            http_port: Some(suggested_http),
        });
        println!("Added OTel source (grpc={}, http={})", suggested_grpc, suggested_http);
    }

    let nginx_detected = looks_running("nginx")
        || docker_container_exists("nginx")
        || Path::new("/var/log/nginx").exists();
    let postgres_detected = looks_running("postgres")
        || docker_container_exists("postgres")
        || Path::new("/var/log/postgresql").exists();

    println!(
        "Detection summary -> nginx: {}, postgres: {}",
        if nginx_detected { "found" } else { "not found" },
        if postgres_detected { "found" } else { "not found" }
    );

    if nginx_detected
        && Confirm::new()
            .with_prompt("Detected nginx environment. Add nginx source?")
            .default(true)
            .interact()?
    {
        sources.push(Source::Nginx {
            access_log: Some("/var/log/nginx/access.log".into()),
            error_log: Some("/var/log/nginx/error.log".into()),
        });
        println!("Added nginx source");
    }

    if postgres_detected
        && Confirm::new()
            .with_prompt("Detected postgres environment. Add postgres source?")
            .default(true)
            .interact()?
    {
        sources.push(Source::Postgres {
            path: Some("/var/log/postgresql/*.log".into()),
        });
        println!("Added postgres source");
    }

    loop {
        let items = vec!["otel", "nginx", "postgres", "file", "syslog", "done"];
        let choice = Select::new()
            .with_prompt("Add another source")
            .items(&items)
            .default(items.len() - 1)
            .interact()?;

        match items[choice] {
            "otel" => {
                if sources.iter().any(|s| matches!(s, Source::OTel { .. })) {
                    println!("OTEL source already configured. Skipping duplicate.");
                    continue;
                }

                let grpc_port: u16 = Input::new()
                    .with_prompt("OTEL gRPC port (apps send OTLP/gRPC here)")
                    .default(first_available_port(4317, &used_ports))
                    .interact_text()?;

                let mut otel_reserved = HashSet::new();
                otel_reserved.insert(grpc_port);
                let default_http = next_available_port(4318, &used_ports, &otel_reserved);

                let http_port: u16 = Input::new()
                    .with_prompt("OTEL HTTP port (apps send OTLP/HTTP here)")
                    .default(default_http)
                    .interact_text()?;

                sources.push(Source::OTel {
                    grpc_port: Some(grpc_port),
                    http_port: Some(http_port),
                });
            }
            "nginx" => {
                if sources.iter().any(|s| matches!(s, Source::Nginx { .. })) {
                    println!("Nginx source already configured. Skipping duplicate.");
                    continue;
                }

                let access: String = Input::new()
                    .with_prompt("Access log path")
                    .default("/var/log/nginx/access.log".into())
                    .interact_text()?;

                let error: String = Input::new()
                    .with_prompt("Error log path")
                    .default("/var/log/nginx/error.log".into())
                    .interact_text()?;

                sources.push(Source::Nginx {
                    access_log: Some(access),
                    error_log: Some(error),
                });
            }
            "postgres" => {
                if sources.iter().any(|s| matches!(s, Source::Postgres { .. })) {
                    println!("Postgres source already configured. Skipping duplicate.");
                    continue;
                }

                let path: String = Input::new()
                    .with_prompt("Postgres log path")
                    .default("/var/log/postgresql/*.log".into())
                    .interact_text()?;

                sources.push(Source::Postgres { path: Some(path) });
            }
            "file" => {
                let path: String = Input::new()
                    .with_prompt("File source path")
                    .default("/var/log/app.log".into())
                    .interact_text()?;

                sources.push(Source::File { path });
            }
            "syslog" => {
                if sources.iter().any(|s| matches!(s, Source::Syslog { .. })) {
                    println!("Syslog source already configured. Skipping duplicate.");
                    continue;
                }

                let port: u16 = Input::new()
                    .with_prompt("Syslog port (devices/services send syslog here)")
                    .default(suggested_syslog)
                    .interact_text()?;

                sources.push(Source::Syslog { port });
            }
            "done" => break,
            _ => {}
        }
    }

    if sources.is_empty() {
        println!("No sources selected. Adding default OTel source.");
        sources.push(Source::OTel {
            grpc_port: Some(suggested_grpc),
            http_port: Some(suggested_http),
        });
    }

    ////////////////////////////////////////////////////////
    // ROUTES
    ////////////////////////////////////////////////////////

    let mut routes = Vec::new();

    while Confirm::new()
        .with_prompt("Add route?")
        .interact()? 
    {
        let name: String = Input::new()
            .with_prompt("Route name")
            .interact_text()?;

        let condition: String = Input::new()
            .with_prompt("Condition (VRL)")
            .interact_text()?;

        routes.push(Route { name, condition });
    }

    ////////////////////////////////////////////////////////
    // SINKS
    ////////////////////////////////////////////////////////

    let mut sinks = Vec::new();

    while Confirm::new()
        .with_prompt("Add sink?")
        .interact()? 
    {
        let protocols = vec!["http", "loki"];
        let p_idx = Select::new()
            .with_prompt("Protocol")
            .items(&protocols)
            .default(0)
            .interact()?;

        let endpoint: String = Input::new()
            .with_prompt("Endpoint")
            .default(if protocols[p_idx] == "http" {
                "http://host.docker.internal:8000/logs".into()
            } else {
                "http://localhost:3100".into()
            })
            .interact_text()?;

        let route = if routes.is_empty() {
            None
        } else {
            let mut route_items: Vec<String> = vec!["<none>".into()];
            route_items.extend(routes.iter().map(|r| r.name.clone()));

            let route_index = Select::new()
                .with_prompt("Attach sink to route")
                .items(&route_items)
                .default(0)
                .interact()?;

            if route_index == 0 {
                None
            } else {
                Some(route_items[route_index].clone())
            }
        };

        let priority: String = Input::new()
            .with_prompt("Priority (optional)")
            .allow_empty(true)
            .interact_text()?;

        sinks.push(Sink {
            endpoint,
            protocol: Some(protocols[p_idx].to_string()),
            route,
            priority: priority.parse().ok(),
            filter: None,
            tls: None,
        });
    }

    ////////////////////////////////////////////////////////
    // TRANSFORMS
    ////////////////////////////////////////////////////////

    let pii = Confirm::new()
        .with_prompt("Enable PII masking?")
        .default(true)
        .interact()?;

    let transforms = Transforms {
        pii_masking: pii,
    };

    ////////////////////////////////////////////////////////
    // RESOURCES
    ////////////////////////////////////////////////////////

    let cpus: String = Input::new()
        .with_prompt("CPU limit")
        .default("2.0".into())
        .interact_text()?;

    let memory: String = Input::new()
        .with_prompt("Memory limit")
        .default("512M".into())
        .interact_text()?;

    let resources = Some(Resources {
        cpus: Some(cpus),
        memory: Some(memory),
    });

    ////////////////////////////////////////////////////////
    // BUFFER
    ////////////////////////////////////////////////////////

    let max_size_mb: u32 = Input::new()
        .with_prompt("Buffer max size (MB)")
        .default(300u32)
        .interact_text()?;

    let max_events: u32 = Input::new()
        .with_prompt("Batch max events")
        .default(50u32)
        .interact_text()?;

    let timeout_secs: u32 = Input::new()
        .with_prompt("Batch timeout (seconds)")
        .default(1u32)
        .interact_text()?;

    let retry_attempts: u32 = Input::new()
        .with_prompt("Retry attempts")
        .default(10u32)
        .interact_text()?;

    let retry_backoff_secs: u32 = Input::new()
        .with_prompt("Retry backoff (seconds)")
        .default(1u32)
        .interact_text()?;

    let buffer = Some(BufferConfig {
        max_size_mb: Some(max_size_mb),
        max_events: Some(max_events),
        timeout_secs: Some(timeout_secs),
        retry_attempts: Some(retry_attempts),
        retry_backoff_secs: Some(retry_backoff_secs),
    });

    ////////////////////////////////////////////////////////
    // BUILD CONFIG
    ////////////////////////////////////////////////////////

    let cfg = Config {
        project,
        sources,
        transforms: Some(transforms),
        sinks,
        routes: if routes.is_empty() { None } else { Some(routes) },
        resources,
        buffer,
    };
    let mut cfg = cfg;

    validate_source_ports(&mut cfg.sources)?;

    let yaml = serde_yaml::to_string(&cfg)?;

println!("\n================ CONFIG PREVIEW ================\n");
println!("{}", yaml);
println!("===============================================\n");

let path = "g17.yaml";

if Path::new(path).exists() {
    let overwrite = dialoguer::Confirm::new()
        .with_prompt("g17.yaml already exists. Overwrite?")
        .default(false)
        .interact()?;

    if !overwrite {
        println!("Aborted. Existing file preserved.");
        return Ok(());
    }
}

// confirm before writing
let confirm = dialoguer::Confirm::new()
    .with_prompt("Write this config to g17.yaml?")
    .default(true)
    .interact()?;

if confirm {
    std::fs::write("g17.yaml", yaml)?;
    println!("Config written to g17.yaml");

    if Confirm::new()
        .with_prompt("Generate vector.toml, docker-compose.yml and .env now?")
        .default(true)
        .interact()?
    {
        generator::generate_vector_config(&cfg)?;
        generator::generate_docker_compose(&cfg)?;
        generator::generate_env(&cfg)?;
        println!("Generated vector.toml, docker-compose.yml and .env");
    }
} else {
    println!("Aborted. Config not saved.");
}
Ok(())

   }

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Mutex, OnceLock};

    #[test]
    fn test_suggest_otel_ports_default_sequence() {
        let used = HashSet::new();
        let (grpc, http) = suggest_otel_ports(&used);
        assert_eq!(grpc, 4317);
        assert_eq!(http, 4318);
        assert_ne!(grpc, http);
    }

    #[test]
    fn test_suggest_otel_ports_when_grpc_busy() {
        let mut used = HashSet::new();
        used.insert(4317);

        let (grpc, http) = suggest_otel_ports(&used);
        assert_eq!(grpc, 4318);
        assert_eq!(http, 4319);
        assert_ne!(grpc, http);
    }

    #[test]
    fn test_suggest_otel_ports_when_common_ports_busy() {
        let mut used = HashSet::new();
        used.insert(4317);
        used.insert(4318);
        used.insert(4319);

        let (grpc, http) = suggest_otel_ports(&used);
        assert_eq!(grpc, 4320);
        assert_eq!(http, 4321);
        assert_ne!(grpc, http);
    }

    #[test]
    fn test_validate_source_ports_reassigns_conflicts() {
        static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
        let _guard = LOCK
            .get_or_init(|| Mutex::new(()))
            .lock()
            .expect("test lock poisoned");

        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let busy_port = listener
            .local_addr()
            .expect("read listener addr")
            .port();

        let mut sources = vec![
            Source::OTel {
                grpc_port: Some(busy_port),
                http_port: Some(busy_port),
            },
            Source::Syslog { port: busy_port },
        ];

        validate_source_ports_with_prompt(&mut sources, |_kind, _current, _suggested| Ok(true))
            .expect("validation should succeed");

        drop(listener);

        match &sources[0] {
            Source::OTel {
                grpc_port,
                http_port,
            } => {
                assert_ne!(*grpc_port, Some(busy_port));
                assert_ne!(*http_port, Some(busy_port));
                assert_ne!(grpc_port, http_port);
            }
            _ => panic!("expected otel source"),
        }

        match &sources[1] {
            Source::Syslog { port } => {
                assert_ne!(*port, busy_port);

                let otel_ports = match &sources[0] {
                    Source::OTel {
                        grpc_port,
                        http_port,
                    } => (*grpc_port, *http_port),
                    _ => (None, None),
                };

                assert_ne!(Some(*port), otel_ports.0);
                assert_ne!(Some(*port), otel_ports.1);
            }
            _ => panic!("expected syslog source"),
        }
    }
}
