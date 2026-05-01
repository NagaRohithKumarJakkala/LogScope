use crate::config::{Config, MongoDbMode, Sink, SinkDeliveryMode, Source};
use anyhow::{Result, bail};
use std::collections::HashSet;

pub fn validate(cfg: &Config) -> Result<()> {
    validate_sources(cfg)?;
    validate_routes(cfg)?;
    validate_sinks(cfg)?;
    validate_vm_monitoring(cfg)?;
    Ok(())
}

//////////////////////////////////////////////////////////
// SOURCE VALIDATION
//////////////////////////////////////////////////////////

fn validate_sources(cfg: &Config) -> Result<()> {
    if cfg.sources.is_empty() {
        bail!(
            "No sources configured in g17.yaml. At least one source is required.\n\
             Run 'g17 wizard' to configure sources or add sources to g17.yaml manually.\n\
             Example: sources:\n  - type: otel\n    grpc_port: 4317\n    http_port: 4318"
        );
    }

    let mut singleton_sources = HashSet::new();
    for source in &cfg.sources {
        validate_mongodb_source(source)?;

        let key = source_key(source);
        if !singleton_sources.insert(key) {
            bail!(
                "Duplicate source type '{}' found in g17.yaml. Please keep only one entry for this source type.",
                key
            );
        }
    }

    Ok(())
}

fn validate_mongodb_source(source: &Source) -> Result<()> {
    let Source::MongoDb {
        mode,
        path,
        local_path,
        container_name,
        ssh_host,
        ssh_port,
        ssh_user,
        remote_log_path,
        ..
    } = source
    else {
        return Ok(());
    };

    let selected_mode = mode.clone().unwrap_or(MongoDbMode::LocalFile);

    match selected_mode {
        MongoDbMode::LocalFile => {
            let resolved = local_path
                .as_ref()
                .or(path.as_ref())
                .map(|v| v.trim())
                .unwrap_or("");

            if resolved.is_empty() {
                bail!("MongoDB local_file mode requires a non-empty local path");
            }

            if !resolved.starts_with('/') {
                bail!("MongoDB local_file path must be an absolute Linux path: {}", resolved);
            }
        }
        MongoDbMode::DockerContainer => {
            let cname = container_name.as_ref().map(|v| v.trim()).unwrap_or("");
            if cname.is_empty() {
                bail!("MongoDB docker_container mode requires container_name");
            }
        }
        MongoDbMode::RemoteSsh => {
            let host = ssh_host.as_ref().map(|v| v.trim()).unwrap_or("");
            let user = ssh_user.as_ref().map(|v| v.trim()).unwrap_or("");
            let rpath = remote_log_path.as_ref().map(|v| v.trim()).unwrap_or("");
            let port = ssh_port.unwrap_or(22);

            if host.is_empty() {
                bail!("MongoDB remote_ssh mode requires ssh_host");
            }

            if user.is_empty() {
                bail!("MongoDB remote_ssh mode requires ssh_user");
            }

            if rpath.is_empty() {
                bail!("MongoDB remote_ssh mode requires remote_log_path");
            }

            if port == 0 {
                bail!("MongoDB remote_ssh mode requires a valid ssh_port");
            }
        }
    }

    Ok(())
}

fn source_key(source: &Source) -> &'static str {
    match source {
        Source::OTel { .. } => "otel",
        Source::Postgres { .. } => "postgres",
        Source::MySql { .. } => "mysql",
        Source::Redis { .. } => "redis",
        Source::MongoDb { .. } => "mongodb",
        Source::NodeJs { .. } => "nodejs",
        Source::Nginx { .. } => "nginx",
        Source::File { .. } => "file",
        Source::Syslog { .. } => "syslog",
        Source::DockerLogs { .. } => "docker_logs",
        Source::Kafka { .. } => "kafka",
        Source::Elasticsearch { .. } => "elasticsearch",
        Source::Datadog { .. } => "datadog",
    }
}

//////////////////////////////////////////////////////////
// ROUTE VALIDATION
//////////////////////////////////////////////////////////

fn validate_routes(cfg: &Config) -> Result<()> {
    if let Some(routes) = &cfg.routes {
        let mut names = HashSet::new();

        for r in routes {
            if !names.insert(&r.name) {
                bail!("Duplicate route name: {}", r.name);
            }

            if r.condition.trim().is_empty() {
                bail!("Route '{}' has empty condition", r.name);
            }
        }
    }

    Ok(())
}

//////////////////////////////////////////////////////////
// SINK VALIDATION
//////////////////////////////////////////////////////////

fn validate_sinks(cfg: &Config) -> Result<()> {
    let route_names: HashSet<String> = cfg
        .routes
        .as_ref()
        .map(|r| r.iter().map(|x| x.name.clone()).collect())
        .unwrap_or_default();

    for (i, sink) in cfg.sinks.iter().enumerate() {
        validate_sink_protocol(i, sink)?;
        validate_sink_route(i, sink, &route_names)?;
        validate_sink_delivery_mode(i, sink)?;
    }

    Ok(())
}

fn validate_vm_monitoring(cfg: &Config) -> Result<()> {
    if let Some(vm_cfg) = &cfg.vm_monitoring {
        if vm_cfg.enabled {
            let interval = vm_cfg.heartbeat_interval_secs.unwrap_or(30);
            if interval == 0 {
                bail!("vm_monitoring.heartbeat_interval_secs must be > 0");
            }
        }
    }

    Ok(())
}

fn validate_sink_protocol(i: usize, sink: &Sink) -> Result<()> {
    let protocol = sink.protocol.as_deref().unwrap_or("http");

    match protocol {
        "http" | "loki" | "socket" | "console" => Ok(()),
        _ => bail!("Sink {} has invalid protocol: {}", i, protocol),
    }
}

fn validate_sink_route(
    i: usize,
    sink: &Sink,
    route_names: &HashSet<String>,
) -> Result<()> {
    if let Some(route) = &sink.route {
        if !route_names.contains(route) {
            bail!("Sink {} references unknown route: {}", i, route);
        }
    }
    Ok(())
}

fn validate_sink_delivery_mode(i: usize, sink: &Sink) -> Result<()> {
    let Some(mode) = sink.delivery_mode.as_ref() else {
        return Ok(());
    };

    match mode {
        SinkDeliveryMode::Local => Ok(()),
        SinkDeliveryMode::Internet => {
            let tls_enabled = sink
                .tls
                .as_ref()
                .and_then(|tls| tls.enabled)
                .unwrap_or(false);

            if !tls_enabled {
                bail!("Sink {} is marked as internet delivery but TLS is disabled", i);
            }

            let protocol = sink.protocol.as_deref().unwrap_or("http");

            match protocol {
                "http" | "loki" => {
                    if !sink.endpoint.starts_with("https://") {
                        bail!(
                            "Sink {} uses {} internet delivery but endpoint is not HTTPS",
                            i,
                            protocol
                        );
                    }
                }
                "socket" => {
                    let has_scheme = sink.endpoint.contains("://");
                    let has_host_port = sink.endpoint.contains(':');

                    if has_scheme || !has_host_port {
                        bail!(
                            "Sink {} uses socket internet delivery but endpoint must be host:port (example: 192.168.36.111:15005)",
                            i
                        );
                    }
                }
                "console" => {
                    bail!(
                        "Sink {} uses console protocol which does not support internet delivery",
                        i
                    );
                }
                _ => {}
            }

            Ok(())
        }
    }
}
