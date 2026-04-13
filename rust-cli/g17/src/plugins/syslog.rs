use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct SyslogPlugin;

impl SourcePlugin for SyslogPlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Syslog { port } = source {
            ctx.legacy_inputs.push("syslog");

            ctx.sources.push_str("\n[sources.syslog]\n");
            ctx.sources.push_str("type = \"syslog\"\n");
            ctx.sources
                .push_str(&format!("address = \"0.0.0.0:{}\"\n", port));
            ctx.sources.push_str("mode = \"tcp\"\n");
        }
    }
}
