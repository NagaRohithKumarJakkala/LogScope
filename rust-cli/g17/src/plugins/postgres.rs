use crate::config::Source;
use crate::plugins::{prompt_optional_string, prompt_required_string, SourceContext, SourcePlugin};
use anyhow::Result;

/// PostgreSQL Plugin - Collects logs from PostgreSQL log files
/// 
/// Supported configurations:
/// - Custom log paths (defaults to /var/log/postgresql/*.log)
/// - Recursive file matching with glob patterns
/// - Automatic read_from=end for live log streaming
pub struct PostgresPlugin;

impl SourcePlugin for PostgresPlugin {
    fn name(&self) -> &'static str {
        "PostgreSQL"
    }

    fn prompt(&self) -> Result<Source> {
        let path = prompt_required_string("PostgreSQL log path", "/var/log/postgresql/*.log")?;
        let service_name = prompt_optional_string("Service name (optional)", None)?;

        Ok(Source::Postgres {
            path: Some(path),
            service_name,
        })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Postgres { path, service_name } = source {
            // Use provided path or default to standard PostgreSQL log location
            let log_path = path.clone().unwrap_or("/var/log/postgresql/*.log".into());

            // Validate path is not empty
            if log_path.is_empty() {
                eprintln!("Warning: PostgreSQL log path is empty, using default");
                return;
            }

            ctx.sources.push_str("\n[sources.postgres_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", log_path));
            ctx.sources.push_str("read_from = \"end\"\n");
            ctx.sources.push_str("fingerprint.strategy = \"device_and_inode\"\n");

            if let Some(svc) = service_name {
                ctx.sources.push_str("\n[transforms.postgres_logs_enrich]\n");
                ctx.sources.push_str("type = \"remap\"\n");
                ctx.sources.push_str("inputs = [\"postgres_logs\"]\n");
                ctx.sources.push_str(&format!("source = '''\n.service_name = \"{}\"\n'''\n", svc));
                ctx.legacy_inputs.push("postgres_logs_enrich");
            } else {
                ctx.legacy_inputs.push("postgres_logs");
            }
        }
    }
}
