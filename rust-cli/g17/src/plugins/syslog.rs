use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct SyslogPlugin;

impl SourcePlugin for SyslogPlugin {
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
