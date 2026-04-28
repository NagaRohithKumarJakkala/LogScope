use crate::config::Source;
use crate::plugins::{prompt_optional_string, prompt_required_string, SourceContext, SourcePlugin};
use anyhow::Result;
use dialoguer::Select;

pub struct FilePlugin;

impl SourcePlugin for FilePlugin {
    fn name(&self) -> &'static str {
        "File"
    }

    fn prompt(&self) -> Result<Source> {
        let path = prompt_required_string("File source path", "/var/log/app.log")?;
        let read_from_options = vec!["end", "beginning"];
        let read_from_idx = Select::new()
            .with_prompt("Read from (end=tail new lines, beginning=backfill entire file)")
            .items(&read_from_options)
            .default(0)
            .interact()?;
        let service_name = prompt_optional_string("Service name (optional)", None)?;

        Ok(Source::File {
            path,
            read_from: Some(read_from_options[read_from_idx].to_string()),
            service_name,
        })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::File { path, read_from, service_name } = source {
            ctx.sources.push_str("\n[sources.file_logs]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources.push_str(&format!("include = [\"{}\"]\n", path));
            
            let read_mode = read_from.as_deref().unwrap_or("end");
            ctx.sources.push_str(&format!("read_from = \"{}\"\n", read_mode));

            if let Some(svc) = service_name {
                ctx.sources.push_str("\n[transforms.file_logs_enrich]\n");
                ctx.sources.push_str("type = \"remap\"\n");
                ctx.sources.push_str("inputs = [\"file_logs\"]\n");
                ctx.sources.push_str(&format!("source = '''\n.service_name = \"{}\"\n'''\n", svc));
                ctx.legacy_inputs.push("file_logs_enrich");
            } else {
                ctx.legacy_inputs.push("file_logs");
            }
        }
    }
}
