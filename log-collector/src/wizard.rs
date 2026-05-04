use crate::config::{
    BufferConfig, Config, MongoDbMode, Resources, Route, Sink, SinkDeliveryMode, Source,
    TLSConfig, Transforms, VMMonitoring,
};
use crate::plugins::{self, source_kind};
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
        Source::MongoDb {
            mode,
            path,
            local_path,
            container_name,
            ssh_host,
            ssh_port,
            remote_log_path,
            ..
        } => {
            let selected_mode = mode.clone().unwrap_or(MongoDbMode::LocalFile);
            match selected_mode {
                MongoDbMode::LocalFile => format!(
                    "mongodb (local_file path={})",
                    local_path
                        .as_deref()
                        .or(path.as_deref())
                        .unwrap_or("/var/log/mongo/mongo.log")
                ),
                MongoDbMode::DockerContainer => format!(
                    "mongodb (docker_container name={})",
                    container_name.as_deref().unwrap_or("mongodb")
                ),
                MongoDbMode::RemoteSsh => format!(
                    "mongodb (remote_ssh {}:{} path={})",
                    ssh_host.as_deref().unwrap_or("unknown-host"),
                    ssh_port.unwrap_or(22),
                    remote_log_path.as_deref().unwrap_or("/var/log/mongo/mongo.log")
                ),
            }
        }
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
    let plugins = plugins::available_plugins();
    let plugin_items: Vec<String> = plugins.iter().map(|plugin| plugin.name().to_string()).collect();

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
                let mut items = plugin_items.clone();
                items.push("cancel".to_string());

                let choice = Select::new()
                    .with_prompt("Select source type")
                    .items(&items)
                    .default(0)
                    .interact()?;

                let selected = &items[choice];
                if selected == "cancel" {
                    continue;
                }

                let plugin = plugins
                    .iter()
                    .find(|plugin| plugin.name() == selected)
                    .expect("plugin menu and registry out of sync");

                if !plugin.allow_multiple() && sources.iter().any(|source| source_kind(source) == plugin.name()) {
                    println!("{} source already configured. Skipping duplicate.", plugin.name());
                    continue;
                }

                match plugin.prompt() {
                    Ok(source) => sources.push(source),
                    Err(err) => {
                        println!("Failed to configure {}: {}", plugin.name(), err);
                    }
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

        let delivery_modes = vec!["local", "internet"];
        let delivery_mode_idx = Select::new()
            .with_prompt("Delivery mode")
            .items(&delivery_modes)
            .default(0)
            .interact()?;

        let delivery_mode = match delivery_mode_idx {
            0 => Some(SinkDeliveryMode::Local),
            _ => Some(SinkDeliveryMode::Internet),
        };

        let endpoint: String = Input::new()
            .with_prompt("Endpoint")
            .default(match (protocols[p_idx], delivery_mode.as_ref()) {
                ("http", Some(SinkDeliveryMode::Internet)) => "https://your-public-domain-or-ip".into(),
                ("http", _) => "http://host.docker.internal:15005".into(),
                ("loki", _) => "http://localhost:3100".into(),
                ("socket", _) => "127.0.0.1:15017".into(),
                ("console", _) => "stdout".into(),
                _ => String::new(),
            })
            .interact_text()?;

        let enable_tls = Confirm::new()
            .with_prompt("Enable TLS/mTLS for this sink?")
            .default(matches!(delivery_mode, Some(SinkDeliveryMode::Internet)) || endpoint.starts_with("https://"))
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
            delivery_mode,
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
        generator::generate_tls_assets_script(&cfg)?;
        println!("Generated vector.toml, docker-compose.yml and .env");

        let has_tls = cfg
            .sinks
            .iter()
            .any(|sink| sink.tls.as_ref().and_then(|tls| tls.enabled).unwrap_or(false));
        if has_tls {
            println!("TLS is enabled for at least one sink.");
            println!("Run ./certs/generate-certs.sh (or ./generate-certs.sh if certs is not writable) to generate certs.");
        }
    }
} else {
    println!("Aborted. Config not saved.");
}
Ok(())

   }

#[cfg(test)]
mod tests {
}
