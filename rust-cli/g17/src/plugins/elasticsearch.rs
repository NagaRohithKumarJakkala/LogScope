use crate::config::Source;
use crate::config::ElasticsearchAuth;
use crate::plugins::{prompt_bool, prompt_required_string, prompt_u16, SourceContext, SourcePlugin};
use anyhow::Result;

/// Elasticsearch Plugin - Queries logs from Elasticsearch indices
/// Supports authentication, custom host/port, and index patterns
pub struct ElasticsearchPlugin;

impl SourcePlugin for ElasticsearchPlugin {
    fn name(&self) -> &'static str {
        "Elasticsearch"
    }

    fn allow_multiple(&self) -> bool {
        false
    }

    fn prompt(&self) -> Result<Source> {
        let host = prompt_required_string("Elasticsearch host", "localhost")?;
        let port = prompt_u16("Elasticsearch port", 9200)?;
        let index = prompt_required_string("Index pattern", "logs-*")?;

        let auth = if prompt_bool("Configure Elasticsearch basic auth?", false)? {
            let username = prompt_required_string("Elasticsearch username", "")?;
            let password = prompt_required_string("Elasticsearch password", "")?;
            Some(ElasticsearchAuth {
                username: Some(username),
                password: Some(password),
            })
        } else {
            None
        };

        Ok(Source::Elasticsearch {
            host: Some(host),
            port: Some(port),
            index: Some(index),
            auth,
        })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Elasticsearch {
            host,
            port,
            index,
            auth,
        } = source
        {
            // Validate and set defaults
            let es_host = host.as_deref().unwrap_or("localhost");
            let es_port = port.unwrap_or(9200);
            let index_pattern = index.as_deref().unwrap_or("logs-*");

            ctx.otel_inputs.push("elasticsearch_logs");

            ctx.sources.push_str("\n[sources.elasticsearch_logs]\n");
            ctx.sources.push_str("type = \"elasticsearch\"\n");
            ctx.sources.push_str(&format!(
                "endpoints = [\"http://{}:{}\"]
",
                es_host, es_port
            ));
            ctx.sources
                .push_str(&format!("index = \"{}\"\n", index_pattern));

            // Add authentication if provided
            if let Some(es_auth) = auth {
                if let Some(username) = &es_auth.username {
                    if let Some(password) = &es_auth.password {
                        ctx.sources.push_str(&format!(
                            "auth.strategy = \"basic\"\n"
                        ));
                        ctx.sources.push_str(&format!(
                            "auth.user = \"{}\"\n",
                            username
                        ));
                        ctx.sources.push_str(&format!(
                            "auth.password = \"{}\"\n",
                            password
                        ));
                    }
                }
            }

            // Query configuration for log extraction
            ctx.sources.push_str(
                "query = { \"range\": { \"@timestamp\": { \"gte\": \"now-1h\" } } }\n"
            );
            ctx.sources.push_str("mode = \"log_stream\"\n");
        }
    }
}
