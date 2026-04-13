use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

/// Datadog Plugin - Integrates with Datadog APM and log collection
/// Formats logs for Datadog's intake API with proper service tagging
pub struct DatadogPlugin;

impl SourcePlugin for DatadogPlugin {
    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Datadog {
            api_key,
            site,
            service,
        } = source
        {
            // Validate and set defaults
            let dd_site = site.as_deref().unwrap_or("datadoghq.com");
            let dd_service = service.as_deref().unwrap_or("g17-service");

            // Datadog API key is required
            if api_key.is_none() {
                eprintln!("Warning: Datadog API key not provided. Set via environment or config.");
            }

            ctx.otel_inputs.push("datadog_logs");

            ctx.sources.push_str("\n[sources.datadog_logs]\n");
            ctx.sources.push_str("type = \"datadog_agent\"\n");
            ctx.sources.push_str(&format!(
                "default_api_key = \"$DATADOG_API_KEY\"\n"
            ));
            ctx.sources
                .push_str(&format!("site = \"{}\"\n", dd_site));
            ctx.sources.push_str(&format!(
                "default_service = \"{}\"\n",
                dd_service
            ));

            // Add transforms for Datadog formatting
            ctx.transforms.push_str("\n[transforms.dd_format]\n");
            ctx.transforms
                .push_str("type = \"remap\"\n");
            ctx.transforms
                .push_str("inputs = [\"datadog_logs\"]\n");
            ctx.transforms.push_str(&format!(
                ". |= merge({{\"service\": \"{}\"}})\n",
                dd_service
            ));

            ctx.last_transform = Some("dd_format");
        }
    }
}
