use crate::config::Source;
use anyhow::Result;
use dialoguer::{Confirm, Input};

pub mod file;
pub mod mongodb;
pub mod mysql;
pub mod nginx;
pub mod nodejs;
pub mod otel;
pub mod postgres;
pub mod redis;
pub mod syslog;
pub mod kafka;
pub mod elasticsearch;
pub mod datadog;
pub mod docker_logs;

//////////////////////////////////////////////////////////
// CONTEXT (THIS IS WHAT YOU ARE MISSING)
//////////////////////////////////////////////////////////

pub struct SourceContext {
    pub sources: String,
    pub transforms: String,
    pub otel_inputs: Vec<&'static str>,
    pub legacy_inputs: Vec<&'static str>,
    pub last_transform: Option<&'static str>,
}

pub fn prompt_required_string(prompt: &str, default: &str) -> Result<String> {
    let value: String = Input::new()
        .with_prompt(prompt)
        .default(default.to_string())
        .interact_text()?;
    Ok(value)
}

pub fn prompt_optional_string(prompt: &str, default: Option<&str>) -> Result<Option<String>> {
    let mut input = Input::<String>::new();
    input = input.with_prompt(prompt).allow_empty(true);
    if let Some(default) = default {
        input = input.default(default.to_string());
    }

    let value = input.interact_text()?;
    let trimmed = value.trim();
    if trimmed.is_empty() {
        Ok(None)
    } else {
        Ok(Some(trimmed.to_string()))
    }
}

pub fn prompt_u16(prompt: &str, default: u16) -> Result<u16> {
    let value: u16 = Input::new()
        .with_prompt(prompt)
        .default(default)
        .interact_text()?;
    Ok(value)
}

pub fn prompt_bool(prompt: &str, default: bool) -> Result<bool> {
    Ok(Confirm::new().with_prompt(prompt).default(default).interact()?)
}

pub fn prompt_csv(prompt: &str, default: &str) -> Result<Vec<String>> {
    let value: String = Input::new()
        .with_prompt(prompt)
        .default(default.to_string())
        .interact_text()?;

    Ok(value
        .split(',')
        .map(|part| part.trim())
        .filter(|part| !part.is_empty())
        .map(|part| part.to_string())
        .collect())
}

impl SourceContext {
    pub fn new() -> Self {
        Self {
            sources: String::new(),
            transforms: String::new(),
            otel_inputs: Vec::new(),
            legacy_inputs: Vec::new(),
            last_transform: None,
        }
    }
}

//////////////////////////////////////////////////////////
// TRAIT
//////////////////////////////////////////////////////////

pub trait SourcePlugin {
    fn name(&self) -> &'static str;

    fn allow_multiple(&self) -> bool {
        true
    }

    fn prompt(&self) -> Result<Source>;

    fn generate(&self, ctx: &mut SourceContext, source: &Source);
}

pub fn available_plugins() -> Vec<Box<dyn SourcePlugin>> {
    vec![
        Box::new(otel::OTelPlugin),
        Box::new(syslog::SyslogPlugin),
        Box::new(file::FilePlugin),
        Box::new(postgres::PostgresPlugin),
        Box::new(mysql::MySqlPlugin),
        Box::new(redis::RedisPlugin),
        Box::new(mongodb::MongoDbPlugin),
        Box::new(nodejs::NodeJsPlugin),
        Box::new(nginx::NginxPlugin),
        Box::new(docker_logs::DockerLogsPlugin),
        Box::new(kafka::KafkaPlugin),
        Box::new(elasticsearch::ElasticsearchPlugin),
        Box::new(datadog::DatadogPlugin),
    ]
}

pub fn source_kind(source: &Source) -> &'static str {
    match source {
        Source::OTel { .. } => "OpenTelemetry",
        Source::File { .. } => "File",
        Source::Syslog { .. } => "Syslog",
        Source::Postgres { .. } => "PostgreSQL",
        Source::MySql { .. } => "MySQL",
        Source::Redis { .. } => "Redis",
        Source::MongoDb { .. } => "MongoDB",
        Source::NodeJs { .. } => "Node.js",
        Source::Nginx { .. } => "Nginx",
        Source::DockerLogs { .. } => "Docker Logs",
        Source::Kafka { .. } => "Kafka",
        Source::Elasticsearch { .. } => "Elasticsearch",
        Source::Datadog { .. } => "Datadog",
    }
}

//////////////////////////////////////////////////////////
// DISPATCH
//////////////////////////////////////////////////////////

pub fn dispatch(source: &Source) -> Box<dyn SourcePlugin> {
    match source {
        Source::Postgres { .. } => Box::new(postgres::PostgresPlugin),
        Source::MySql { .. } => Box::new(mysql::MySqlPlugin),
        Source::Redis { .. } => Box::new(redis::RedisPlugin),
        Source::MongoDb { .. } => Box::new(mongodb::MongoDbPlugin),
        Source::NodeJs { .. } => Box::new(nodejs::NodeJsPlugin),
        Source::Nginx { .. } => Box::new(nginx::NginxPlugin),
        Source::OTel { .. } => Box::new(otel::OTelPlugin),
        Source::File { .. } => Box::new(file::FilePlugin),
        Source::Syslog { .. } => Box::new(syslog::SyslogPlugin),
        Source::Kafka { .. } => Box::new(kafka::KafkaPlugin),
        Source::Elasticsearch { .. } => Box::new(elasticsearch::ElasticsearchPlugin),
        Source::Datadog { .. } => Box::new(datadog::DatadogPlugin),
        Source::DockerLogs { .. } => Box::new(docker_logs::DockerLogsPlugin),
    }
}
