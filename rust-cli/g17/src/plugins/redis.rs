use crate::config::Source;
use crate::plugins::{prompt_optional_string, prompt_required_string, SourceContext, SourcePlugin};
use anyhow::Result;

pub struct RedisPlugin;

impl SourcePlugin for RedisPlugin {
    fn name(&self) -> &'static str {
        "Redis"
    }

    fn prompt(&self) -> Result<Source> {
        let path = prompt_required_string("Redis log path", "/var/log/redis/redis-server.log")?;
        let service_name = prompt_optional_string("Service name (optional)", None)?;

        Ok(Source::Redis {
            path: Some(path),
            service_name,
        })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Redis { path, service_name } = source {
            let log_path = path.clone().unwrap_or("/var/log/redis/redis-server.log".into());

            if log_path.is_empty() {
                return;
            }

            ctx.sources.push_str("\n[sources.redis_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", log_path));
            ctx.sources.push_str("read_from = \"end\"\n");

            if let Some(svc) = service_name {
                ctx.sources.push_str("\n[transforms.redis_logs_enrich]\n");
                ctx.sources.push_str("type = \"remap\"\n");
                ctx.sources.push_str("inputs = [\"redis_logs\"]\n");
                ctx.sources.push_str(&format!("source = '''\n.service_name = \"{}\"\n'''\n", svc));
                ctx.legacy_inputs.push("redis_logs_enrich");
            } else {
                ctx.legacy_inputs.push("redis_logs");
            }
        }
    }
}
