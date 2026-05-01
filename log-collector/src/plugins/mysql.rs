use crate::config::Source;
use crate::plugins::{prompt_optional_string, prompt_required_string, SourceContext, SourcePlugin};
use anyhow::Result;

/// MySQL Plugin - Collects logs from MySQL/MariaDB log files
///
/// Supported configurations:
/// - Custom log paths (defaults to /var/log/mysql/*.log)
/// - Handles both error and general logs
/// - Live log streaming with fingerprint deduplication
pub struct MySqlPlugin;

impl SourcePlugin for MySqlPlugin {
    fn name(&self) -> &'static str {
        "MySQL"
    }

    fn prompt(&self) -> Result<Source> {
        let path = prompt_required_string("MySQL log path", "/var/log/mysql/*.log")?;
        let service_name = prompt_optional_string("Service name (optional)", None)?;

        Ok(Source::MySql {
            path: Some(path),
            service_name,
        })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::MySql { path, service_name } = source {
            let log_path = path.clone().unwrap_or("/var/log/mysql/*.log".into());

            if log_path.is_empty() {
                eprintln!("Warning: MySQL log path is empty, using default");
                return;
            }

            ctx.sources.push_str("\n[sources.mysql_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", log_path));
            ctx.sources.push_str("read_from = \"end\"\n");
            ctx.sources.push_str("fingerprint.strategy = \"device_and_inode\"\n");

            if let Some(svc) = service_name {
                ctx.sources.push_str("\n[transforms.mysql_logs_enrich]\n");
                ctx.sources.push_str("type = \"remap\"\n");
                ctx.sources.push_str("inputs = [\"mysql_logs\"]\n");
                ctx.sources.push_str(&format!("source = '''\n.service_name = \"{}\"\n'''\n", svc));
                ctx.legacy_inputs.push("mysql_logs_enrich");
            } else {
                ctx.legacy_inputs.push("mysql_logs");
            }
        }
    }
}
