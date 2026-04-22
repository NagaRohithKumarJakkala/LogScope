use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct FilePlugin;

impl SourcePlugin for FilePlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::File { path, read_from } = source {
            ctx.legacy_inputs.push("file_logs");

            ctx.sources.push_str("\n[sources.file_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources.push_str(&format!("include = [\"{}\"]\n", path));
            
            let read_mode = read_from.as_deref().unwrap_or("end");
            ctx.sources.push_str(&format!("read_from = \"{}\"\n", read_mode));
        }
    }
}
