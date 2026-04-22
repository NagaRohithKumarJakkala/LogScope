use crate::config::Source;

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
    fn generate(&self, ctx: &mut SourceContext, source: &Source);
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
