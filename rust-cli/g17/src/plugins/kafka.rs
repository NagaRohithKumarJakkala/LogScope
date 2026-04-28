use crate::config::Source;
use crate::config::KafkaAuth;
use crate::plugins::{prompt_bool, prompt_csv, prompt_required_string, SourceContext, SourcePlugin};
use anyhow::Result;

/// Kafka Plugin - Ingests logs from Apache Kafka topics
/// Supports authentication, multiple brokers and topics, and TLS encryption
pub struct KafkaPlugin;

impl SourcePlugin for KafkaPlugin {
    fn name(&self) -> &'static str {
        "Kafka"
    }

    fn allow_multiple(&self) -> bool {
        false
    }

    fn prompt(&self) -> Result<Source> {
        let brokers = prompt_csv("Kafka brokers (comma-separated)", "localhost:9092")?;
        let topics = prompt_csv("Kafka topics (comma-separated)", "logs")?;
        let group_id = prompt_required_string("Consumer group ID", "g17-collector")?;

        let auth = if prompt_bool("Configure Kafka authentication?", false)? {
            let username = prompt_required_string("Kafka username", "")?;
            let password = prompt_required_string("Kafka password", "")?;
            let ssl = prompt_bool("Enable Kafka SSL/TLS?", false)?;

            Some(KafkaAuth {
                username: Some(username),
                password: Some(password),
                ssl: Some(ssl),
            })
        } else {
            None
        };

        Ok(Source::Kafka {
            brokers: Some(brokers),
            topics: Some(topics),
            group_id: Some(group_id),
            auth,
        })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Kafka {
            brokers,
            topics,
            group_id,
            auth,
        } = source
        {
            // Validate required fields with sensible defaults
            let broker_list = brokers
                .as_ref()
                .and_then(|b| {
                    if b.is_empty() {
                        None
                    } else {
                        Some(b.join(","))
                    }
                })
                .unwrap_or_else(|| "localhost:9092".into());

            let topic_list = topics
                .as_ref()
                .and_then(|t| {
                    if t.is_empty() {
                        None
                    } else {
                        Some(t.join(","))
                    }
                })
                .unwrap_or_else(|| "logs".into());

            let group = group_id
                .as_deref()
                .unwrap_or("g17-collector");

            ctx.otel_inputs.push("kafka_logs");

            ctx.sources.push_str("\n[sources.kafka_logs]\n");
            ctx.sources.push_str("type = \"kafka\"\n");
            ctx.sources
                .push_str(&format!("bootstrap_servers = \"{}\"\n", broker_list));
            ctx.sources
                .push_str(&format!("group_id = \"{}\"\n", group));
            ctx.sources
                .push_str(&format!("topics = [\"{}\"]\n", topic_list));

            // Add authentication if provided
            if let Some(auth_config) = auth {
                if let Some(username) = &auth_config.username {
                    ctx.sources
                        .push_str(&format!("username = \"{}\"\n", username));
                }
                if let Some(password) = &auth_config.password {
                    ctx.sources
                        .push_str(&format!("password = \"{}\"\n", password));
                }
                if let Some(true) = auth_config.ssl {
                    ctx.sources.push_str("tls = { enabled = true }\n");
                }
            }

            // Auto-offset reset strategy
            ctx.sources
                .push_str("auto_offset_reset = \"beginning\"\n");
        }
    }
}
