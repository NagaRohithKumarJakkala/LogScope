use crate::config::Source;
use crate::plugins::{prompt_csv, SourceContext, SourcePlugin};
use anyhow::Result;

pub struct DockerLogsPlugin;

impl SourcePlugin for DockerLogsPlugin {
    fn name(&self) -> &'static str {
        "Docker Logs"
    }

    fn allow_multiple(&self) -> bool {
        false
    }

    fn prompt(&self) -> Result<Source> {
        let containers = prompt_csv(
            "Include containers (comma-separated, leave blank for all)",
            "",
        )?;

        Ok(Source::DockerLogs {
            include_containers: if containers.is_empty() { None } else { Some(containers) },
        })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::DockerLogs { include_containers } = source {
            ctx.sources.push_str("\n[sources.docker_logs]\n");
            ctx.sources.push_str("type = \"docker_logs\"\n");

            if let Some(containers) = include_containers {
                if !containers.is_empty() {
                    let container_array = containers
                        .iter()
                        .map(|c| format!("\"{}\"", c))
                        .collect::<Vec<_>>()
                        .join(", ");
                    ctx.sources.push_str(&format!("include_containers = [{}]\n", container_array));
                }
            }

            // Docker logs automatically map the container name to .container_name
            // We use a small remap here to apply it to .service_name so the rest of the pipeline picks it up
            ctx.sources.push_str("\n[transforms.docker_logs_enrich]\n");
            ctx.sources.push_str("type = \"remap\"\n");
            ctx.sources.push_str("inputs = [\"docker_logs\"]\n");
            ctx.sources.push_str("source = '''\n");
            ctx.sources.push_str("if exists(.container_name) {\n");
            ctx.sources.push_str("    .service_name = to_string!(.container_name)\n");
            ctx.sources.push_str("}\n");
            ctx.sources.push_str("'''\n");

            // We add the enriched output to legacy inputs
            ctx.legacy_inputs.push("docker_logs_enrich");
        }
    }
}
