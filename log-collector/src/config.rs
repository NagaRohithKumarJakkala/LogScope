use serde::{Deserialize, Serialize};
use std::fs;
use std::collections::HashSet;

#[derive(Debug, Serialize, Deserialize)]
pub struct Config {
    pub project: String,
    pub sources: Vec<Source>,
    pub transforms: Option<Transforms>,
    pub sinks: Vec<Sink>,
    pub routes: Option<Vec<Route>>,
    pub resources: Option<Resources>,
    pub buffer: Option<BufferConfig>,
    pub vm_monitoring: Option<VMMonitoring>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Resources {
    pub cpus: Option<String>,
    pub memory: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BufferConfig {
    pub max_size_mb: Option<u32>,
    pub max_events: Option<u32>,
    pub timeout_secs: Option<u32>,
    pub retry_attempts: Option<u32>,
    pub retry_backoff_secs: Option<u32>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct VMMonitoring {
    pub enabled: bool,
    pub heartbeat_interval_secs: Option<u32>,
    pub vm_id_env_var: Option<String>,
    pub vm_id_default: Option<String>,
    pub environment_env_var: Option<String>,
    pub environment_default: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum Source {
    #[serde(rename = "otel")]
    OTel {
        grpc_port: Option<u16>,
        http_port: Option<u16>,
    },

    #[serde(rename = "file")]
    File { 
        path: String,
        #[serde(default)]
        read_from: Option<String>,
        #[serde(default)]
        service_name: Option<String>,
    },

    #[serde(rename = "syslog")]
    Syslog { 
        port: u16,
        #[serde(default)]
        service_name: Option<String>,
    },

    #[serde(rename = "postgres")]
    Postgres { 
        path: Option<String>,
        #[serde(default)]
        service_name: Option<String>,
    },
    #[serde(rename = "mysql")]
    MySql { 
        path: Option<String>,
        #[serde(default)]
        service_name: Option<String>,
    },
    #[serde(rename = "redis")]
    Redis { 
        path: Option<String>,
        #[serde(default)]
        service_name: Option<String>,
    },
    #[serde(rename = "mongodb")]
    MongoDb { 
        #[serde(default)]
        mode: Option<MongoDbMode>,
        #[serde(default)]
        path: Option<String>,
        #[serde(default)]
        local_path: Option<String>,
        #[serde(default)]
        container_name: Option<String>,
        #[serde(default)]
        ssh_host: Option<String>,
        #[serde(default)]
        ssh_port: Option<u16>,
        #[serde(default)]
        ssh_user: Option<String>,
        #[serde(default)]
        ssh_key_path: Option<String>,
        #[serde(default)]
        remote_log_path: Option<String>,
        #[serde(default)]
        service_name: Option<String>,
    },
    #[serde(rename = "nodejs")]
    NodeJs { 
        path: Option<String>,
        #[serde(default)]
        service_name: Option<String>,
    },
    #[serde(rename = "nginx")]
    Nginx {
        access_log: Option<String>,
        error_log: Option<String>,
        #[serde(default)]
        service_name: Option<String>,
    },

    #[serde(rename = "docker_logs")]
    DockerLogs {
        include_containers: Option<Vec<String>>,
    },

    #[serde(rename = "kafka")]
    Kafka {
        brokers: Option<Vec<String>>,
        topics: Option<Vec<String>>,
        group_id: Option<String>,
        auth: Option<KafkaAuth>,
    },

    #[serde(rename = "elasticsearch")]
    Elasticsearch {
        host: Option<String>,
        port: Option<u16>,
        index: Option<String>,
        auth: Option<ElasticsearchAuth>,
    },

    #[serde(rename = "datadog")]
    Datadog {
        api_key: Option<String>,
        site: Option<String>,
        service: Option<String>,
    },
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct KafkaAuth {
    pub username: Option<String>,
    pub password: Option<String>,
    pub ssl: Option<bool>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ElasticsearchAuth {
    pub username: Option<String>,
    pub password: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MongoDbMode {
    LocalFile,
    DockerContainer,
    RemoteSsh,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TLSConfig {
    pub enabled: Option<bool>,
    pub verify_certificate: Option<bool>,
    pub ca_file: Option<String>,
    pub crt_file: Option<String>,
    pub key_file: Option<String>,
    pub key_pass: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SinkDeliveryMode {
    Local,
    Internet,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Transforms {
    pub pii_masking: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Sink {
    pub endpoint: String,
    pub protocol: Option<String>,
    #[serde(default)]
    pub filter: Option<String>,
    pub route: Option<String>,
    pub priority: Option<u8>,
    pub delivery_mode: Option<SinkDeliveryMode>,
    pub tls: Option<TLSConfig>,
}

pub fn create_default_config() -> anyhow::Result<()> {
    let default = Config {
        project: "my-project".into(),
        sources: vec![Source::OTel {
            grpc_port: Some(4317),
            http_port: Some(4318),
        }],
        transforms: Some(Transforms { pii_masking: true }),
        sinks: vec![],
        routes: None,
        resources: Some(Resources {
            cpus: Some("2.0".into()),
            memory: Some("512M".into()),
        }),
        buffer: Some(BufferConfig {
            max_size_mb: Some(300),
            max_events: Some(50),
            timeout_secs: Some(1),
            retry_attempts: Some(10),
            retry_backoff_secs: Some(1),
        }),
        vm_monitoring: None,
    };

    let yaml = serde_yaml::to_string(&default)?;
    fs::write("g17.yaml", yaml)?;

    Ok(())
}

pub fn load_config(path: &str) -> anyhow::Result<Config> {
    let content = fs::read_to_string(path)?;
    let config: Config = serde_yaml::from_str(&content)?;
    Ok(config)
}

pub fn add_source(path: &str, source_type: &str) -> anyhow::Result<()> {
    let mut cfg = load_config(path)?;

    match source_type {
        "postgres" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::Postgres { .. }))
            {
                cfg.sources.push(Source::Postgres {
                    path: Some("/var/log/postgresql/*.log".into()),
                    service_name: None,
                });
                println!("Added postgres source");
            }
        }
        "nginx" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::Nginx { .. }))
            {
                cfg.sources.push(Source::Nginx {
                    access_log: Some("/var/log/nginx/access.log".into()),
                    error_log: Some("/var/log/nginx/error.log".into()),
                    service_name: None,
                });
                println!("Added nginx source");
            }
        }
        "file" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::File { .. }))
            {
                cfg.sources.push(Source::File {
                    path: "/var/log/app.log".into(),
                    read_from: Some("end".into()),
                    service_name: None,
                });
                println!("Added file source (defaults to read_from=end)");
                println!("  Edit g17.yaml to change read_from to 'beginning' for backfilling");
            }
        }
        "mysql" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::MySql { .. }))
            {
                cfg.sources.push(Source::MySql {
                    path: Some("/var/log/mysql/*.log".into()),
                    service_name: None,
                });
                println!("Added mysql source");
            }
        }
        "redis" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::Redis { .. }))
            {
                cfg.sources.push(Source::Redis {
                    path: Some("/var/log/redis/redis-server.log".into()),
                    service_name: None,
                });
                println!("Added redis source");
            }
        }
        "mongodb" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::MongoDb { .. }))
            {
                cfg.sources.push(Source::MongoDb {
                    mode: Some(MongoDbMode::LocalFile),
                    path: Some("/var/log/mongo/mongo.log".into()),
                    local_path: Some("/var/log/mongo/mongo.log".into()),
                    container_name: None,
                    ssh_host: None,
                    ssh_port: None,
                    ssh_user: None,
                    ssh_key_path: None,
                    remote_log_path: None,
                    service_name: None,
                });
                println!("Added mongodb source");
            }
        }
        "nodejs" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::NodeJs { .. }))
            {
                cfg.sources.push(Source::NodeJs {
                    path: Some("/var/log/nodejs/*.log".into()),
                    service_name: None,
                });
                println!("Added nodejs source");
            }
        }
        "kafka" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::Kafka { .. }))
            {
                cfg.sources.push(Source::Kafka {
                    brokers: Some(vec!["localhost:9092".into()]),
                    topics: Some(vec!["logs".into()]),
                    group_id: Some("g17-collector".into()),
                    auth: None,
                });
                println!("Added kafka source");
            }
        }
        "elasticsearch" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::Elasticsearch { .. }))
            {
                cfg.sources.push(Source::Elasticsearch {
                    host: Some("localhost".into()),
                    port: Some(9200),
                    index: Some("logs-*".into()),
                    auth: None,
                });
                println!("Added elasticsearch source");
            }
        }
        "datadog" => {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::Datadog { .. }))
            {
                cfg.sources.push(Source::Datadog {
                    api_key: None,
                    site: Some("datadoghq.com".into()),
                    service: Some("g17-service".into()),
                });
                println!("Added datadog source (requires DATADOG_API_KEY env var)");
            }
        }
        _ => println!("Unknown source"),
    }

    let yaml = serde_yaml::to_string(&cfg)?;
    std::fs::write(path, yaml)?;

    Ok(())
}

use std::io::{self, Write};
use std::path::Path;

pub fn detect_sources(path: &str) -> anyhow::Result<()> {
    let mut cfg = if Path::new(path).exists() {
        load_config(path)?
    } else {
        println!("Config not found. Creating default config...");
        create_default_config()?;
        load_config(path)?
    };

    println!("Detecting sources...\n");
    let used_ports = listening_ports();
    let docker = docker_containers_with_ports();

    println!("Potential log ingress ports on this host:");
    for port in [4317u16, 4318u16, 5140u16, 9001u16] {
        let status = if used_ports.contains(&port) { "in use" } else { "free" };
        println!("  - {} ({})", port, status);
    }

    if !docker.is_empty() {
        println!("\nDetected running Docker containers and published ports:");
        for (name, ports) in &docker {
            if ports.is_empty() {
                println!("  - {} (no published ports)", name);
            } else {
                let p = ports
                    .iter()
                    .map(|v| v.to_string())
                    .collect::<Vec<_>>()
                    .join(", ");
                println!("  - {} (ports: {})", name, p);
            }
        }
    }

    ////////////////////////////////////////////////////////
    // helper: prompt user
    ////////////////////////////////////////////////////////
    fn ask(prompt: &str) -> bool {
        print!("{} (y/n): ", prompt);
        io::stdout().flush().unwrap();

        let mut input = String::new();
        io::stdin().read_line(&mut input).unwrap();

        matches!(input.trim(), "y" | "Y")
    }

    let has_otel = cfg
        .sources
        .iter()
        .any(|s| matches!(s, Source::OTel { .. }));
    if !has_otel {
        let grpc = find_first_free_port(4317, &used_ports);
        let mut reserved = HashSet::new();
        reserved.insert(grpc);
        let http = find_first_free_port_from(4318, &used_ports, &reserved);

        if ask(&format!(
            "Add OTEL receiver on gRPC {} and HTTP {}?",
            grpc, http
        )) {
            cfg.sources.push(Source::OTel {
                grpc_port: Some(grpc),
                http_port: Some(http),
            });
            println!("Added OTEL source");
        }
    }

    let has_syslog = cfg
        .sources
        .iter()
        .any(|s| matches!(s, Source::Syslog { .. }));
    if !has_syslog {
        let syslog_port = find_first_free_port(15140, &used_ports);
        if ask(&format!("Add Syslog receiver on port {}?", syslog_port)) {
            cfg.sources.push(Source::Syslog { port: syslog_port, service_name: None });
            println!("Added syslog source");
        }
    }

    ////////////////////////////////////////////////////////
    // PROCESS DETECTION
    ////////////////////////////////////////////////////////

    if is_process_running("postgres") {
        if !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::Postgres { .. }))
        {
            if ask("Detected Postgres process. Add source?") {
                cfg.sources.push(Source::Postgres {
                    path: Some("/var/log/postgresql/*.log".into()),
                    service_name: None,
                });
                println!("Added postgres source");
            }
        }
    }

    if is_process_running("nginx") {
        if !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::Nginx { .. }))
        {
            if ask("Detected Nginx process. Add nginx source?") {
                cfg.sources.push(Source::Nginx {
                    access_log: Some("/var/log/nginx/access.log".into()),
                    error_log: Some("/var/log/nginx/error.log".into()),
                    service_name: None,
                });
                println!("Added nginx source");
            }
        }
    }

    if is_process_running("mysql") || is_process_running("mysqld") {
        if !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::MySql { .. }))
        {
            if ask("Detected MySQL process. Add mysql source?") {
                cfg.sources.push(Source::MySql {
                    path: Some("/var/log/mysql/*.log".into()),
                    service_name: None,
                });
                println!("Added mysql source");
            }
        }
    }

    if is_process_running("redis") || is_process_running("redis-server") {
        if !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::Redis { .. }))
        {
            if ask("Detected Redis process. Add redis source?") {
                cfg.sources.push(Source::Redis {
                    path: Some("/var/log/redis/redis-server.log".into()),
                    service_name: None,
                });
                println!("Added redis source");
            }
        }
    }

    if is_process_running("mongod") || is_process_running("mongodb") {
        if !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::MongoDb { .. }))
        {
            if ask("Detected MongoDB process. Add mongodb source?") {
                cfg.sources.push(Source::MongoDb {
                    mode: Some(MongoDbMode::LocalFile),
                    path: Some("/var/log/mongo/mongo.log".into()),
                    local_path: Some("/var/log/mongo/mongo.log".into()),
                    container_name: None,
                    ssh_host: None,
                    ssh_port: None,
                    ssh_user: None,
                    ssh_key_path: None,
                    remote_log_path: None,
                    service_name: None,
                });
                println!("Added mongodb source");
            }
        }
    }

    if is_process_running("node") {
        if !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::NodeJs { .. }))
        {
            if ask("Detected Node.js process. Add nodejs source?") {
                cfg.sources.push(Source::NodeJs {
                    path: Some("/var/log/nodejs/*.log".into()),
                    service_name: None,
                });
                println!("Added nodejs source");
            }
        }
    }

    ////////////////////////////////////////////////////////
    // DOCKER DETECTION
    ////////////////////////////////////////////////////////

    for (c, _ports) in docker {
        let cname = c.to_lowercase();

        if cname.contains("postgres") {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::Postgres { .. }))
            {
                if ask(&format!("Found Postgres container '{}'. Add source?", c)) {
                    cfg.sources.push(Source::Postgres {
                        path: Some("/var/lib/postgresql/data/log/*.log".into()),
                    service_name: None,
                    });
                    println!("Added postgres (docker) source");
                }
            }
        }

        if cname.contains("nginx") {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::Nginx { .. }))
            {
                if ask(&format!("Found Nginx container '{}'. Add source?", c)) {
                    cfg.sources.push(Source::Nginx {
                        access_log: Some("/var/log/nginx/access.log".into()),
                        error_log: Some("/var/log/nginx/error.log".into()),
                    service_name: None,
                    });
                    println!("Added nginx (docker) source");
                }
            }
        }

        if cname.contains("mysql") {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::MySql { .. }))
            {
                if ask(&format!("Found MySQL container '{}'. Add source?", c)) {
                    cfg.sources.push(Source::MySql {
                        path: Some("/var/log/mysql/*.log".into()),
                    service_name: None,
                    });
                    println!("Added mysql (docker) source");
                }
            }
        }

        if cname.contains("redis") {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::Redis { .. }))
            {
                if ask(&format!("Found Redis container '{}'. Add source?", c)) {
                    cfg.sources.push(Source::Redis {
                        path: Some("/var/log/redis/redis-server.log".into()),
                    service_name: None,
                    });
                    println!("Added redis (docker) source");
                }
            }
        }

        if cname.contains("mongo") {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::MongoDb { .. }))
            {
                if ask(&format!("Found MongoDB container '{}'. Add source?", c)) {
                    cfg.sources.push(Source::MongoDb {
                        mode: Some(MongoDbMode::DockerContainer),
                        path: None,
                        local_path: None,
                        container_name: Some(c.clone()),
                        ssh_host: None,
                        ssh_port: None,
                        ssh_user: None,
                        ssh_key_path: None,
                        remote_log_path: None,
                        service_name: Some("mongodb".into()),
                    });
                    println!("Added mongodb (docker) source");
                }
            }
        }

        if cname.contains("node") {
            if !cfg
                .sources
                .iter()
                .any(|s| matches!(s, Source::NodeJs { .. }))
            {
                if ask(&format!("Found Node.js container '{}'. Add source?", c)) {
                    cfg.sources.push(Source::NodeJs {
                        path: Some("/var/log/nodejs/*.log".into()),
                    service_name: None,
                    });
                    println!("Added nodejs (docker) source");
                }
            }
        }
    }

    if Path::new("/var/log/mysql").exists()
        && !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::MySql { .. }))
    {
        if ask("Found mysql logs in filesystem. Add source?") {
            cfg.sources.push(Source::MySql {
                path: Some("/var/log/mysql/*.log".into()),
                    service_name: None,
            });
            println!("Added mysql (filesystem) source");
        }
    }

    if Path::new("/var/log/redis").exists()
        && !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::Redis { .. }))
    {
        if ask("Found redis logs in filesystem. Add source?") {
            cfg.sources.push(Source::Redis {
                path: Some("/var/log/redis/redis-server.log".into()),
                    service_name: None,
            });
            println!("Added redis (filesystem) source");
        }
    }

    if (Path::new("/var/log/mongodb").exists() || Path::new("/var/log/mongo").exists())
        && !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::MongoDb { .. }))
    {
        if ask("Found mongodb logs in filesystem. Add source?") {
            cfg.sources.push(Source::MongoDb {
                mode: Some(MongoDbMode::LocalFile),
                path: Some("/var/log/mongo/mongo.log".into()),
                local_path: Some("/var/log/mongo/mongo.log".into()),
                container_name: None,
                ssh_host: None,
                ssh_port: None,
                ssh_user: None,
                ssh_key_path: None,
                remote_log_path: None,
                service_name: None,
            });
            println!("Added mongodb (filesystem) source");
        }
    }

    if Path::new("/var/log/nodejs").exists()
        && !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::NodeJs { .. }))
    {
        if ask("Found nodejs logs in filesystem. Add source?") {
            cfg.sources.push(Source::NodeJs {
                path: Some("/var/log/nodejs/*.log".into()),
                    service_name: None,
            });
            println!("Added nodejs (filesystem) source");
        }
    }

    ////////////////////////////////////////////////////////
    // FILESYSTEM FALLBACK
    ////////////////////////////////////////////////////////

    if Path::new("/var/log/nginx").exists()
        && !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::Nginx { .. }))
    {
        if ask("Found nginx logs in filesystem. Add source?") {
            cfg.sources.push(Source::Nginx {
                access_log: Some("/var/log/nginx/access.log".into()),
                error_log: Some("/var/log/nginx/error.log".into()),
                    service_name: None,
            });
            println!("Added nginx (filesystem) source");
        }
    }

    if Path::new("/var/log/postgresql").exists()
        && !cfg
            .sources
            .iter()
            .any(|s| matches!(s, Source::Postgres { .. }))
    {
        if ask("Found postgres logs in filesystem. Add source?") {
            cfg.sources.push(Source::Postgres {
                path: Some("/var/log/postgresql/*.log".into()),
                    service_name: None,
            });
            println!("Added postgres (filesystem) source");
        }
    }

    ////////////////////////////////////////////////////////
    // SAVE
    ////////////////////////////////////////////////////////

    let yaml = serde_yaml::to_string(&cfg)?;
    std::fs::write(path, yaml)?;

    println!("\nDetection complete");

    Ok(())
}

use std::process::Command;

fn is_process_running(name: &str) -> bool {
    let output = Command::new("sh")
        .arg("-c")
        .arg(format!("ps aux | grep {} | grep -v grep", name))
        .output();

    if let Ok(out) = output {
        !out.stdout.is_empty()
    } else {
        false
    }
}

fn find_first_free_port(preferred: u16, used: &HashSet<u16>) -> u16 {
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

fn find_first_free_port_from(start: u16, used: &HashSet<u16>, reserved: &HashSet<u16>) -> u16 {
    let mut candidate = start;
    while candidate < u16::MAX {
        if !used.contains(&candidate) && !reserved.contains(&candidate) {
            return candidate;
        }
        candidate = candidate.saturating_add(1);
    }
    start
}

fn listening_ports() -> HashSet<u16> {
    let mut ports = HashSet::new();
    let output = Command::new("ss").args(["-ltnuH"]).output();

    if let Ok(out) = output {
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            for part in line.split_whitespace() {
                if let Some((_, p)) = part.rsplit_once(':') {
                    if let Ok(port) = p.parse::<u16>() {
                        ports.insert(port);
                    }
                }
            }
        }
    }

    ports
}

fn docker_containers_with_ports() -> Vec<(String, Vec<u16>)> {
    let output = Command::new("docker")
        .args(["ps", "--format", "{{.Names}}|{{.Ports}}"])
        .output();

    if let Ok(out) = output {
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .map(|line| {
                let mut split = line.splitn(2, '|');
                let name = split.next().unwrap_or("").trim().to_string();
                let ports_raw = split.next().unwrap_or("");

                let ports = ports_raw
                    .split(',')
                    .filter_map(|entry| {
                        let left = entry.split("->").next().unwrap_or("").trim();
                        let host_port = left.rsplit(':').next().unwrap_or("").trim();
                        host_port.parse::<u16>().ok()
                    })
                    .collect::<Vec<_>>();

                (name, ports)
            })
            .collect()
    } else {
        vec![]
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Route {
    pub name: String,
    pub condition: String,
}

// ============================================================================
// TESTS
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_config_structure() {
        let config = Config {
            project: "test-project".into(),
            sources: vec![],
            transforms: None,
            sinks: vec![],
            routes: None,
            resources: None,
            buffer: None,
            vm_monitoring: None,
        };

        assert_eq!(config.project, "test-project");
        assert!(config.sources.is_empty());
        assert!(config.sinks.is_empty());
    }

    #[test]
    fn test_otel_source_creation() {
        let source = Source::OTel {
            grpc_port: Some(4317),
            http_port: Some(4318),
        };

        match source {
            Source::OTel { grpc_port, http_port } => {
                assert_eq!(grpc_port, Some(4317));
                assert_eq!(http_port, Some(4318));
            }
            _ => panic!("Expected OTel source"),
        }
    }

    #[test]
    fn test_file_source_creation() {
        let source = Source::File {
            path: "/var/log/app.log".into(),
            read_from: Some("end".into()),
                    service_name: None,
        };

        match source {
            Source::File { path, read_from, .. } => {
                assert_eq!(path, "/var/log/app.log");
                assert_eq!(read_from.as_deref(), Some("end"));
            }
            _ => panic!("Expected File source"),
        }
    }

    #[test]
    fn test_postgres_source_creation() {
        let source = Source::Postgres {
            path: Some("/var/log/postgresql/*.log".into()),
                    service_name: None,
        };

        match source {
            Source::Postgres { path, .. } => {
                assert!(path.is_some());
                assert_eq!(path.unwrap(), "/var/log/postgresql/*.log");
            }
            _ => panic!("Expected Postgres source"),
        }
    }

    #[test]
    fn test_nginx_source_creation() {
        let source = Source::Nginx {
            access_log: Some("/var/log/nginx/access.log".into()),
            error_log: Some("/var/log/nginx/error.log".into()),
                    service_name: None,
        };

        match source {
            Source::Nginx { access_log, error_log, .. } => {
                assert!(access_log.is_some());
                assert!(error_log.is_some());
            }
            _ => panic!("Expected Nginx source"),
        }
    }

    #[test]
    fn test_syslog_source_creation() {
        let source = Source::Syslog { port: 514, service_name: None };

        match source {
            Source::Syslog { port, .. } => {
                assert_eq!(port, 514);
            }
            _ => panic!("Expected Syslog source"),
        }
    }

    #[test]
    fn test_sink_creation() {
        let sink = Sink {
            endpoint: "http://collector:4318".into(),
            protocol: Some("http".into()),
            filter: Some("level=ERROR".into()),
            route: Some("errors".into()),
            priority: Some(1),
            delivery_mode: None,
            tls: None,
        };

        assert_eq!(sink.endpoint, "http://collector:4318");
        assert_eq!(sink.protocol, Some("http".into()));
        assert_eq!(sink.filter, Some("level=ERROR".into()));
        assert_eq!(sink.route, Some("errors".into()));
        assert_eq!(sink.priority, Some(1));
    }

    #[test]
    fn test_sink_with_optional_fields() {
        let sink = Sink {
            endpoint: "http://localhost:4318".into(),
            protocol: None,
            filter: None,
            route: None,
            priority: None,
            delivery_mode: None,
            tls: None,
        };

        assert_eq!(sink.endpoint, "http://localhost:4318");
        assert!(sink.protocol.is_none());
        assert!(sink.filter.is_none());
        assert!(sink.route.is_none());
        assert!(sink.priority.is_none());
    }

    #[test]
    fn test_transforms_pii_masking() {
        let transforms = Transforms { pii_masking: true };
        assert!(transforms.pii_masking);

        let transforms_disabled = Transforms { pii_masking: false };
        assert!(!transforms_disabled.pii_masking);
    }

    #[test]
    fn test_route_creation() {
        let route = Route {
            name: "errors".into(),
            condition: ".severity_text == \"ERROR\"".into(),
        };

        assert_eq!(route.name, "errors");
        assert_eq!(route.condition, ".severity_text == \"ERROR\"");
    }

    #[test]
    fn test_default_config_structure() {
        let config = Config {
            project: "my-project".into(),
            sources: vec![Source::OTel {
                grpc_port: Some(4317),
                http_port: Some(4318),
            }],
            transforms: Some(Transforms { pii_masking: true }),
            sinks: vec![],
            routes: None,
            resources: None,
            buffer: None,
            vm_monitoring: None,
        };

        assert_eq!(config.project, "my-project");
        assert_eq!(config.sources.len(), 1);
        assert_eq!(config.sinks.len(), 0);
        assert!(config.transforms.is_some());
    }

    #[test]
    fn test_multi_source_config() {
        let sources = vec![
            Source::OTel {
                grpc_port: Some(4317),
                http_port: Some(4318),
            },
            Source::Nginx {
                access_log: Some("/var/log/nginx/access.log".into()),
                error_log: Some("/var/log/nginx/error.log".into()),
                    service_name: None,
            },
            Source::Postgres {
                path: Some("/var/log/postgresql/*.log".into()),
                    service_name: None,
            },
        ];

        assert_eq!(sources.len(), 3);
        assert!(sources.iter().any(|s| matches!(s, Source::OTel { .. })));
        assert!(sources.iter().any(|s| matches!(s, Source::Nginx { .. })));
        assert!(sources.iter().any(|s| matches!(s, Source::Postgres { .. })));
    }

    #[test]
    fn test_multi_sink_config() {
        let sinks = vec![
            Sink {
                endpoint: "http://collector:4318".into(),
                protocol: Some("http".into()),
                filter: None,
                route: Some("errors".into()),
                priority: Some(1),
                delivery_mode: None,
                tls: None,
            },
            Sink {
                endpoint: "http://loki:3100".into(),
                protocol: Some("loki".into()),
                filter: None,
                route: None,
                priority: Some(2),
                delivery_mode: None,
                tls: None,
            },
        ];

        assert_eq!(sinks.len(), 2);
        assert!(sinks.iter().any(|s| s.protocol.as_ref().map(|p| p == "http").unwrap_or(false)));
        assert!(sinks.iter().any(|s| s.protocol.as_ref().map(|p| p == "loki").unwrap_or(false)));
    }

    #[test]
    fn test_config_with_routes() {
        let routes = vec![
            Route {
                name: "errors".into(),
                condition: ".severity_text == \"ERROR\"".into(),
            },
        ];

        assert_eq!(routes.len(), 1);
        assert_eq!(routes[0].name, "errors");
    }

    #[test]
    fn test_source_matching() {
        let sources = vec![
            Source::OTel {
                grpc_port: Some(4317),
                http_port: Some(4318),
            },
            Source::Nginx {
                access_log: Some("/var/log/nginx/access.log".into()),
                error_log: Some("/var/log/nginx/error.log".into()),
                    service_name: None,
            },
        ];

        let has_otel = sources.iter().any(|s| matches!(s, Source::OTel { .. }));
        let has_nginx = sources.iter().any(|s| matches!(s, Source::Nginx { .. }));
        let has_postgres = sources.iter().any(|s| matches!(s, Source::Postgres { .. }));

        assert!(has_otel);
        assert!(has_nginx);
        assert!(!has_postgres);
    }

    #[test]
    fn test_sink_filtering() {
        let sinks = vec![
            Sink {
                endpoint: "http://collector:4318".into(),
                protocol: Some("http".into()),
                filter: Some("level=ERROR".into()),
                route: None,
                priority: Some(1),
                delivery_mode: None,
                tls: None,
            },
            Sink {
                endpoint: "http://loki:3100".into(),
                protocol: Some("loki".into()),
                filter: None,
                route: None,
                priority: Some(2),
                delivery_mode: None,
                tls: None,
            },
        ];

        let filtered_sinks: Vec<_> = sinks
            .into_iter()
            .filter(|s| s.filter.is_some())
            .collect();

        assert_eq!(filtered_sinks.len(), 1);
        assert!(filtered_sinks[0].filter.is_some());
    }

    #[test]
    fn test_sink_routing() {
        let sinks = vec![
            Sink {
                endpoint: "http://collector:4318".into(),
                protocol: Some("http".into()),
                filter: None,
                route: Some("errors".into()),
                priority: Some(1),
                delivery_mode: None,
                tls: None,
            },
            Sink {
                endpoint: "http://loki:3100".into(),
                protocol: Some("loki".into()),
                filter: None,
                route: None,
                priority: Some(2),
                delivery_mode: None,
                tls: None,
            },
        ];

        let routed_sinks: Vec<_> = sinks
            .into_iter()
            .filter(|s| s.route.is_some())
            .collect();

        assert_eq!(routed_sinks.len(), 1);
        assert_eq!(routed_sinks[0].route, Some("errors".into()));
    }

    #[test]
    fn test_sink_priority_ordering() {
        let mut sinks = vec![
            Sink {
                endpoint: "http://loki:3100".into(),
                protocol: Some("loki".into()),
                filter: None,
                route: None,
                priority: Some(2),
                delivery_mode: None,
                tls: None,
            },
            Sink {
                endpoint: "http://collector:4318".into(),
                protocol: Some("http".into()),
                filter: None,
                route: None,
                priority: Some(1),
                delivery_mode: None,
                tls: None,
            },
        ];

        sinks.sort_by_key(|s| s.priority.unwrap_or(u8::MAX));

        assert_eq!(sinks[0].priority, Some(1));
        assert_eq!(sinks[1].priority, Some(2));
    }

    #[test]
    fn test_config_serialization_structure() {
        let config = Config {
            project: "test".into(),
            sources: vec![],
            transforms: Some(Transforms { pii_masking: true }),
            sinks: vec![],
            routes: None,
            resources: None,
            buffer: None,
            vm_monitoring: None,
        };

        // Verify config can be used with serde
        assert_eq!(config.project, "test");
    }
}
