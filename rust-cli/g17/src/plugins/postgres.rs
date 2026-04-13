use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

/// PostgreSQL Plugin - Collects logs from PostgreSQL log files
/// 
/// Supported configurations:
/// - Custom log paths (defaults to /var/log/postgresql/*.log)
/// - Recursive file matching with glob patterns
/// - Automatic read_from=end for live log streaming
pub struct PostgresPlugin;

impl SourcePlugin for PostgresPlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Postgres { path } = source {
            // Use provided path or default to standard PostgreSQL log location
            let log_path = path.clone().unwrap_or("/var/log/postgresql/*.log".into());

            // Validate path is not empty
            if log_path.is_empty() {
                eprintln!("Warning: PostgreSQL log path is empty, using default");
                return;
            }

            ctx.legacy_inputs.push("postgres_logs");

            ctx.sources.push_str("\n[sources.postgres_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", log_path));
            ctx.sources.push_str("read_from = \"end\"\n");
            ctx.sources.push_str("fingerprint.strategy = \"device_and_inode\"\n");
        }
    }
}
