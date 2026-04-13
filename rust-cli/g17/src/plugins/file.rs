use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct FilePlugin;

impl SourcePlugin for FilePlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::File { path } = source {
            ctx.legacy_inputs.push("file_logs");

            ctx.sources.push_str("\n[sources.file_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources.push_str(&format!("include = [\"{}\"]\n", path));
            ctx.sources.push_str("read_from = \"end\"\n");
        }
    }
}
