use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct MongoDbPlugin;

impl SourcePlugin for MongoDbPlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::MongoDb { path, service_name } = source {
            let log_path = path.clone().unwrap_or("/var/log/mongodb/mongod.log".into());

            if log_path.is_empty() {
                return;
            }

            ctx.sources.push_str("\n[sources.mongodb_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", log_path));
            ctx.sources.push_str("read_from = \"end\"\n");

            if let Some(svc) = service_name {
                ctx.sources.push_str("\n[transforms.mongodb_logs_enrich]\n");
                ctx.sources.push_str("type = \"remap\"\n");
                ctx.sources.push_str("inputs = [\"mongodb_logs\"]\n");
                ctx.sources.push_str(&format!("source = '''\n.service_name = \"{}\"\n'''\n", svc));
                ctx.legacy_inputs.push("mongodb_logs_enrich");
            } else {
                ctx.legacy_inputs.push("mongodb_logs");
            }
        }
    }
}
