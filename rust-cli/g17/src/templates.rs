use crate::config::{Config, Source, Route, Transforms, Resources, BufferConfig};
use anyhow::{Result, bail};

pub fn apply(name: &str) -> Result<()> {
    let cfg = match name {
        "nginx" => nginx_template(),
        "otel" => otel_template(),
        "full" => full_template(),
        _ => bail!("Unknown template: {}", name),
    };

    let yaml = serde_yaml::to_string(&cfg)?;
    std::fs::write("g17.yaml", yaml)?;

    println!("Template '{}' written to g17.yaml", name);

    Ok(())
}

//////////////////////////////////////////////////////////
// TEMPLATES
//////////////////////////////////////////////////////////

fn nginx_template() -> Config {
    Config {
        project: "nginx-project".into(),
        sources: vec![Source::Nginx {
            access_log: Some("/var/log/nginx/access.log".into()),
            error_log: Some("/var/log/nginx/error.log".into()),
            service_name: None,
        }],
        transforms: Some(Transforms { pii_masking: true }),
        routes: Some(vec![
            Route {
                name: "errors".into(),
                condition: ".severity_text == \"ERROR\"".into(),
            }
        ]),
        sinks: vec![],
        resources: Some(Resources {
            cpus: Some("2.0".into()),
            memory: Some("512M".into()),
        }),
        buffer: Some(BufferConfig {
            max_size_mb: Some(256),
            max_events: Some(50),
            timeout_secs: Some(1),
            retry_attempts: Some(10),
            retry_backoff_secs: Some(1),
        }),
        vm_monitoring: None,
    }
}

fn otel_template() -> Config {
    Config {
        project: "otel-project".into(),
        sources: vec![Source::OTel {
            grpc_port: Some(4317),
            http_port: Some(4318),
        }],
        transforms: Some(Transforms { pii_masking: true }),
        routes: None,
        sinks: vec![],
        resources: Some(Resources {
            cpus: Some("2.0".into()),
            memory: Some("512M".into()),
        }),
        buffer: Some(BufferConfig {
            max_size_mb: Some(256),
            max_events: Some(50),
            timeout_secs: Some(1),
            retry_attempts: Some(10),
            retry_backoff_secs: Some(1),
        }),
        vm_monitoring: None,
    }
}

fn full_template() -> Config {
    Config {
        project: "full-observability".into(),
        sources: vec![
            Source::OTel {
                grpc_port: Some(4317),
                http_port: Some(4318),
            },
            Source::Nginx {
                access_log: Some("/var/log/nginx/access.log".into()),
                error_log: Some("/var/log/nginx/error.log".into()),
                service_name: None,
            },
        ],
        transforms: Some(Transforms { pii_masking: true }),
        routes: Some(vec![
            Route {
                name: "errors".into(),
                condition: ".severity_text == \"ERROR\"".into(),
            },
            Route {
                name: "payments".into(),
                condition: ".service_name == \"payments\"".into(),
            },
        ]),
        sinks: vec![],
        resources: Some(Resources {
            cpus: Some("2.0".into()),
            memory: Some("512M".into()),
        }),
        buffer: Some(BufferConfig {
            max_size_mb: Some(256),
            max_events: Some(50),
            timeout_secs: Some(1),
            retry_attempts: Some(10),
            retry_backoff_secs: Some(1),
        }),
        vm_monitoring: None,
    }
}
pub fn list() {
    println!("Available templates:");
    println!("  nginx");
    println!("  otel");
    println!("  full");
}
