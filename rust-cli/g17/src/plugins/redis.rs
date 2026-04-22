use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct RedisPlugin;

impl SourcePlugin for RedisPlugin {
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
