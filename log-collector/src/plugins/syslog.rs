use crate::config::Source;
use crate::plugins::{prompt_optional_string, prompt_u16, SourceContext, SourcePlugin};
use anyhow::Result;

pub struct SyslogPlugin;

impl SourcePlugin for SyslogPlugin {
    fn name(&self) -> &'static str {
        "Syslog"
    }

    fn prompt(&self) -> Result<Source> {
        let port = prompt_u16("Syslog port (devices/services send syslog here)", 15140)?;
        let service_name = prompt_optional_string("Service name (optional)", None)?;

        Ok(Source::Syslog { port, service_name })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Syslog { port, service_name } = source {
            ctx.sources.push_str("\n[sources.syslog_logs]\n");
            ctx.sources.push_str("type = \"syslog\"\n");
            ctx.sources.push_str("mode = \"tcp\"\n");
            ctx.sources.push_str(&format!("address = \"0.0.0.0:{}\"\n", port));

            if let Some(svc) = service_name {
                ctx.sources.push_str("\n[transforms.syslog_logs_enrich]\n");
                ctx.sources.push_str("type = \"remap\"\n");
                ctx.sources.push_str("inputs = [\"syslog_logs\"]\n");
                ctx.sources.push_str(&format!("source = '''\n.service_name = \"{}\"\n'''\n", svc));
                ctx.legacy_inputs.push("syslog_logs_enrich");
            } else {
                ctx.legacy_inputs.push("syslog_logs");
            }
        }
    }
}
