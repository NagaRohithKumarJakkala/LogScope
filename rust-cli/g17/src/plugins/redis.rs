use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct RedisPlugin;

impl SourcePlugin for RedisPlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Redis { path } = source {
            let log_path = path
                .clone()
                .unwrap_or("/var/log/redis/redis-server.log".into());

            ctx.legacy_inputs.push("redis_logs");

            ctx.sources.push_str("\n[sources.redis_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", log_path));
            ctx.sources.push_str("read_from = \"end\"\n");
        }
    }
}
