use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct NodeJsPlugin;

impl SourcePlugin for NodeJsPlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::NodeJs { path } = source {
            let log_path = path.clone().unwrap_or("/var/log/nodejs/*.log".into());

            ctx.legacy_inputs.push("nodejs_logs");

            ctx.sources.push_str("\n[sources.nodejs_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", log_path));
            ctx.sources.push_str("read_from = \"end\"\n");
        }
    }
}
