use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct NodeJsPlugin;

impl SourcePlugin for NodeJsPlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::NodeJs { path, service_name } = source {
            let log_path = path.clone().unwrap_or("/var/log/nodejs/app.log".into());

            if log_path.is_empty() {
                return;
            }

            ctx.sources.push_str("\n[sources.nodejs_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", log_path));
            ctx.sources.push_str("read_from = \"end\"\n");

            if let Some(svc) = service_name {
                ctx.sources.push_str("\n[transforms.nodejs_logs_enrich]\n");
                ctx.sources.push_str("type = \"remap\"\n");
                ctx.sources.push_str("inputs = [\"nodejs_logs\"]\n");
                ctx.sources.push_str(&format!("source = '''\n.service_name = \"{}\"\n'''\n", svc));
                ctx.legacy_inputs.push("nodejs_logs_enrich");
            } else {
                ctx.legacy_inputs.push("nodejs_logs");
            }
        }
    }
}
