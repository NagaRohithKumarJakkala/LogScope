use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

/// Kafka Plugin - Ingests logs from Apache Kafka topics
/// Supports authentication, multiple brokers and topics, and TLS encryption
pub struct KafkaPlugin;

impl SourcePlugin for KafkaPlugin {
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
