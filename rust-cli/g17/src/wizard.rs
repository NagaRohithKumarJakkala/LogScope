use crate::config::{BufferConfig, Config, Resources, Route, Sink, Source, TLSConfig, Transforms, VMMonitoring};
use crate::generator;
use anyhow::Result;
use dialoguer::{Input, Select, Confirm};
use std::path::Path;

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

fn prompt_optional_service() -> Option<String> {
    let s: String = Input::new()
        .with_prompt("Service name (optional, press Enter to skip)")
        .allow_empty(true)
        .interact_text().unwrap_or_default();
    if s.trim().is_empty() {
        None
    } else {
        Some(s.trim().to_string())
    }
}

fn source_label(source: &Source) -> String {
    match source {
        Source::OTel { grpc_port, http_port } => format!(
            "otel (grpc={}, http={})",
            grpc_port.unwrap_or(4317),
            http_port.unwrap_or(4318)
        ),
        Source::Nginx {
            access_log,
            error_log,
            ..
        } => format!(
            "nginx (access={}, error={})",
            access_log
                .as_deref()
                .unwrap_or("/var/log/nginx/access.log"),
            error_log.as_deref().unwrap_or("/var/log/nginx/error.log")
        ),
        Source::Postgres { path, .. } => format!(
            "postgres (path={})",
            path.as_deref().unwrap_or("/var/log/postgresql/*.log")
        ),
        Source::MySql { path, .. } => {
            format!("mysql (path={})", path.as_deref().unwrap_or("/var/log/mysql/*.log"))
        }
        Source::MongoDb { path, .. } => format!(
            "mongodb (path={})",
            path.as_deref().unwrap_or("/var/log/mongodb/mongod.log")
        ),
        Source::Redis { path, .. } => format!(
            "redis (path={})",
            path.as_deref().unwrap_or("/var/log/redis/redis-server.log")
        ),
        Source::NodeJs { path, .. } => format!(
            "nodejs (path={})",
            path.as_deref().unwrap_or("/var/log/nodejs/app.log")
        ),
        Source::Kafka {
            brokers,
            topics,
            group_id,
            ..
        } => format!(
            "kafka (brokers={}, topics={}, group={})",
            brokers
                .as_ref()
                .map(|v| v.join(","))
                .unwrap_or_else(|| "localhost:9092".to_string()),
            topics
                .as_ref()
                .map(|v| v.join(","))
                .unwrap_or_else(|| "logs".to_string()),
            group_id.as_deref().unwrap_or("vector-consumer")
        ),
        Source::Elasticsearch {
            host,
            port,
            index,
            ..
        } => format!(
            "elasticsearch ({}:{}, index={})",
            host.as_deref().unwrap_or("localhost"),
            port.unwrap_or(9200),
            index.as_deref().unwrap_or("logs-*")
        ),
        Source::Datadog { site, service, .. } => format!(
            "datadog (site={}, service={})",
            site.as_deref().unwrap_or("datadoghq.com"),
            service.as_deref().unwrap_or("my-service")
        ),
        Source::File { path, read_from, service_name } => format!(
            "file (path={}, read_from={}, service={:?})", 
            path,
            read_from.as_deref().unwrap_or("end"),
            service_name
        ),
        Source::Syslog { port, service_name } => format!("syslog (port={}, service={:?})", port, service_name),
        Source::DockerLogs { include_containers } => format!(
            "docker_logs (containers={})",
            include_containers.as_ref().map(|v| v.join(",")).unwrap_or_else(|| "all".to_string())
        ),
    }
}

pub fn run() -> Result<()> {
    println!("g17 Wizard\n");

    let (detected_project, project_reason) = detect_project_name();
    let project: String = Input::new()
        .with_prompt("Project name")
        .default(detected_project)
        .interact_text()?;

    println!("Project set to '{}'. ({})", project, project_reason);

    let use_project_dir = Confirm::new()
        .with_prompt(format!("Create and use directory './{}' for configs?", project))
        .default(true)
        .interact()?;

    if use_project_dir {
        let dir_path = Path::new(&project);
        std::fs::create_dir_all(dir_path)?;
        std::env::set_current_dir(dir_path)?;
        println!("Switched to directory: ./{}", project);
    }

    ////////////////////////////////////////////////////////
    // SOURCES
    ////////////////////////////////////////////////////////

    let mut sources = Vec::new();

    println!("\nChoose the sources you want to configure.");

    loop {
        let actions = vec![
            "add source",
            "remove last source",
            "remove source by index",
            "show selected sources",
            "done",
        ];

        let action_idx = Select::new()
            .with_prompt("Source selection")
            .items(&actions)
            .default(0)
            .interact()?;

        match actions[action_idx] {
            "add source" => {
                let items = vec![
                    "otel",
                    "syslog",
                    "file",
                    "docker_logs",
                    "kafka",
                    "elasticsearch",
                    "datadog",
                    "cancel",
                ];

                let choice = Select::new()
                    .with_prompt("Select source type")
                    .items(&items)
                    .default(0)
                    .interact()?;

                match items[choice] {
            "otel" => {
                if sources.iter().any(|s| matches!(s, Source::OTel { .. })) {
                    println!("OTEL source already configured. Skipping duplicate.");
                    continue;
                }

                let grpc_port: u16 = Input::new()
                    .with_prompt("OTEL gRPC port (apps send OTLP/gRPC here)")
                    .default(4317)
                    .interact_text()?;

                let http_port: u16 = Input::new()
                    .with_prompt("OTEL HTTP port (apps send OTLP/HTTP here)")
                    .default(4318)
                    .interact_text()?;

                sources.push(Source::OTel {
                    grpc_port: Some(grpc_port),
                    http_port: Some(http_port),
                });
            }
            "kafka" => {
                if sources.iter().any(|s| matches!(s, Source::Kafka { .. })) {
                    println!("Kafka source already configured. Skipping duplicate.");
                    continue;
                }

                let brokers_input: String = Input::new()
                    .with_prompt("Kafka brokers (comma-separated)")
                    .default("localhost:9092".into())
                    .interact_text()?;
                let brokers: Vec<String> = brokers_input.split(',').map(|s| s.trim().to_string()).collect();

                let topics_input: String = Input::new()
                    .with_prompt("Kafka topics (comma-separated)")
                    .default("logs".into())
                    .interact_text()?;
                let topics: Vec<String> = topics_input.split(',').map(|s| s.trim().to_string()).collect();

                let group_id: String = Input::new()
                    .with_prompt("Consumer group ID")
                    .default("vector-consumer".into())
                    .interact_text()?;

                sources.push(Source::Kafka {
                    brokers: Some(brokers),
                    topics: Some(topics),
                    group_id: Some(group_id),
                    auth: None,
                });
            }
            "elasticsearch" => {
                if sources.iter().any(|s| matches!(s, Source::Elasticsearch { .. })) {
                    println!("Elasticsearch source already configured. Skipping duplicate.");
                    continue;
                }

                let host: String = Input::new()
                    .with_prompt("Elasticsearch host")
                    .default("localhost".into())
                    .interact_text()?;

                let port: u16 = Input::new()
                    .with_prompt("Elasticsearch port")
                    .default(9200)
                    .interact_text()?;

                let index: String = Input::new()
                    .with_prompt("Index pattern")
                    .default("logs-*".into())
                    .interact_text()?;

                sources.push(Source::Elasticsearch {
                    host: Some(host),
                    port: Some(port),
                    index: Some(index),
                    auth: None,
                });
            }
            "datadog" => {
                if sources.iter().any(|s| matches!(s, Source::Datadog { .. })) {
                    println!("Datadog source already configured. Skipping duplicate.");
                    continue;
                }

                let api_key: String = Input::new()
                    .with_prompt("Datadog API key")
                    .interact_text()?;

                let site: String = Input::new()
                    .with_prompt("Datadog site (datadoghq.com or datadoghq.eu)")
                    .default("datadoghq.com".into())
                    .interact_text()?;

                let service: String = Input::new()
                    .with_prompt("Service name")
                    .default("my-service".into())
                    .interact_text()?;

                sources.push(Source::Datadog {
                    api_key: Some(api_key),
                    site: Some(site),
                    service: Some(service),
                });
            }
            "file" => {
                let path: String = Input::new()
                    .with_prompt("File source path")
                    .default("/var/log/app.log".into())
                    .interact_text()?;

                let read_from_options = vec!["end", "beginning"];
                let read_from_idx = Select::new()
                    .with_prompt("Read from (end=tail new lines, beginning=backfill entire file)")
                    .items(&read_from_options)
                    .default(0)
                    .interact()?;

                let service_name = prompt_optional_service();

                sources.push(Source::File { 
                    path,
                    read_from: Some(read_from_options[read_from_idx].to_string()),
                    service_name,
                });
            }
            "syslog" => {
                if sources.iter().any(|s| matches!(s, Source::Syslog { .. })) {
                    println!("Syslog source already configured. Skipping duplicate.");
                    continue;
                }

                let port: u16 = Input::new()
                    .with_prompt("Syslog port (devices/services send syslog here)")
                    .default(5140)
                    .interact_text()?;

                let service_name = prompt_optional_service();

                sources.push(Source::Syslog { port, service_name });
            }
            "docker_logs" => {
                if sources.iter().any(|s| matches!(s, Source::DockerLogs { .. })) {
                    println!("Docker Logs source already configured. Skipping duplicate.");
                    continue;
                }

                let containers_input: String = Input::new()
                    .with_prompt("Include containers (comma-separated, press Enter for all)")
                    .allow_empty(true)
                    .interact_text()?;

                let include_containers = if containers_input.trim().is_empty() {
                    None
                } else {
                    Some(containers_input.split(',').map(|s| s.trim().to_string()).collect())
                };

                sources.push(Source::DockerLogs { include_containers });
            }
            "cancel" => {}
            _ => {}
                }
            }
            "remove last source" => {
                if let Some(removed) = sources.pop() {
                    println!("Removed source: {}", source_label(&removed));
                } else {
                    println!("No sources selected yet.");
                }
            }
            "remove source by index" => {
                if sources.is_empty() {
                    println!("No sources selected yet.");
                    continue;
                }

                let mut selected_items: Vec<String> = sources
                    .iter()
                    .enumerate()
                    .map(|(idx, source)| format!("{}. {}", idx + 1, source_label(source)))
                    .collect();
                selected_items.push("cancel".to_string());

                let remove_idx = Select::new()
                    .with_prompt("Select source to remove")
                    .items(&selected_items)
                    .default(0)
                    .interact()?;

                if remove_idx < sources.len() {
                    let removed = sources.remove(remove_idx);
                    println!("Removed source: {}", source_label(&removed));
                }
            }
            "show selected sources" => {
                if sources.is_empty() {
                    println!("No sources selected yet.");
                } else {
                    println!("Selected sources:");
                    for (idx, source) in sources.iter().enumerate() {
                        println!("  {}. {}", idx + 1, source_label(source));
                    }
                }
            }
            "done" => {
                if sources.is_empty() {
                    println!("Select at least one source before continuing.");
                    continue;
                }
                break;
            }
            _ => {}
        }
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
        let protocols = vec!["http", "loki", "socket", "console"];
        let p_idx = Select::new()
            .with_prompt("Protocol")
            .items(&protocols)
            .default(0)
            .interact()?;

        let endpoint: String = Input::new()
            .with_prompt("Endpoint")
            .default(match protocols[p_idx] {
                "http" => "http://host.docker.internal:15005".into(),
                "loki" => "http://localhost:3100".into(),
                "socket" => "127.0.0.1:9000".into(),
                "console" => "stdout".into(),
                _ => "".into(),
            })
            .interact_text()?;

        let enable_tls = Confirm::new()
            .with_prompt("Enable TLS/mTLS for this sink?")
            .default(endpoint.starts_with("https://"))
            .interact()?;

        let tls = if enable_tls {
            let verify_certificate = Confirm::new()
                .with_prompt("Verify upstream TLS certificate?")
                .default(true)
                .interact()?;

            let ca_file: String = Input::new()
                .with_prompt("CA file path (optional)")
                .allow_empty(true)
                .default("/etc/vector/certs/ca.crt".into())
                .interact_text()?;

            let crt_file: String = Input::new()
                .with_prompt("Client cert path (optional; required for mTLS)")
                .allow_empty(true)
                .default("/etc/vector/certs/client.crt".into())
                .interact_text()?;

            let key_file: String = Input::new()
                .with_prompt("Client key path (optional; required for mTLS)")
                .allow_empty(true)
                .default("/etc/vector/certs/client.key".into())
                .interact_text()?;

            let key_pass: String = Input::new()
                .with_prompt("Client key password (optional)")
                .allow_empty(true)
                .interact_text()?;

            Some(TLSConfig {
                enabled: Some(true),
                verify_certificate: Some(verify_certificate),
                ca_file: (!ca_file.trim().is_empty()).then_some(ca_file),
                crt_file: (!crt_file.trim().is_empty()).then_some(crt_file),
                key_file: (!key_file.trim().is_empty()).then_some(key_file),
                key_pass: (!key_pass.trim().is_empty()).then_some(key_pass),
            })
        } else {
            None
        };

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
            tls,
        });
    }

    ////////////////////////////////////////////////////////
    // VM MONITORING
    ////////////////////////////////////////////////////////

    let vm_monitoring = if Confirm::new()
        .with_prompt("Enable VM heartbeat monitoring (for up/down detection)?")
        .default(true)
        .interact()?
    {
        let heartbeat_interval_secs: u32 = Input::new()
            .with_prompt("Heartbeat interval seconds")
            .default(30u32)
            .interact_text()?;

        let vm_id_env_var: String = Input::new()
            .with_prompt("Environment variable for VM ID")
            .default("VM_ID".into())
            .interact_text()?;

        let vm_id_default: String = Input::new()
            .with_prompt("Default VM ID if env var missing")
            .default("unknown-vm".into())
            .interact_text()?;

        let environment_env_var: String = Input::new()
            .with_prompt("Environment variable for VM environment")
            .default("VM_ENV".into())
            .interact_text()?;

        let environment_default: String = Input::new()
            .with_prompt("Default VM environment")
            .default("prod".into())
            .interact_text()?;

        Some(VMMonitoring {
            enabled: true,
            heartbeat_interval_secs: Some(heartbeat_interval_secs),
            vm_id_env_var: Some(vm_id_env_var),
            vm_id_default: Some(vm_id_default),
            environment_env_var: Some(environment_env_var),
            environment_default: Some(environment_default),
        })
    } else {
        None
    };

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
        vm_monitoring,
    };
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
}
