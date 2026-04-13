use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

/// MySQL Plugin - Collects logs from MySQL/MariaDB log files
///
/// Supported configurations:
/// - Custom log paths (defaults to /var/log/mysql/*.log)
/// - Handles both error and general logs
/// - Live log streaming with fingerprint deduplication
pub struct MySqlPlugin;

impl SourcePlugin for MySqlPlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::MySql { path } = source {
            let log_path = path.clone().unwrap_or("/var/log/mysql/*.log".into());

            if log_path.is_empty() {
                eprintln!("Warning: MySQL log path is empty, using default");
                return;
            }

            ctx.legacy_inputs.push("mysql_logs");

            ctx.sources.push_str("\n[sources.mysql_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", log_path));
            ctx.sources.push_str("read_from = \"end\"\n");
            ctx.sources.push_str("fingerprint.strategy = \"device_and_inode\"\n");
        }
    }
}
