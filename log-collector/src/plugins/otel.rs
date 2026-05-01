use crate::config::Source;
use crate::plugins::{prompt_bool, prompt_u16, SourceContext, SourcePlugin};
use anyhow::{bail, Result};

/// OpenTelemetry Plugin - Accepts OTEL logs via gRPC and HTTP protocols
///
/// Supported configurations:
/// - gRPC endpoint (default: 0.0.0.0:4317)
/// - HTTP endpoint (default: 0.0.0.0:4318)
/// - Protocol buffers for efficient binary transmission
/// - Structured log format with metrics support
pub struct OTelPlugin;

impl SourcePlugin for OTelPlugin {
    fn name(&self) -> &'static str {
        "OpenTelemetry"
    }

    fn allow_multiple(&self) -> bool {
        false
    }

    fn prompt(&self) -> Result<Source> {
        let grpc_enabled = prompt_bool("Enable OTEL gRPC input?", true)?;
        let http_enabled = prompt_bool("Enable OTEL HTTP input?", true)?;

        if !grpc_enabled && !http_enabled {
            bail!("At least one OTEL input must be enabled");
        }

        let grpc_port = if grpc_enabled {
            Some(prompt_u16("OTEL gRPC port", 4317)?)
        } else {
            None
        };

        let http_port = if http_enabled {
            Some(prompt_u16("OTEL HTTP port", 4318)?)
        } else {
            None
        };

        Ok(Source::OTel {
            grpc_port,
            http_port,
        })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::OTel {
            grpc_port,
            http_port,
        } = source
        {
            ctx.otel_inputs.push("otlp.logs");

            ctx.sources.push_str("\n[sources.otlp]\n");
            ctx.sources.push_str("type = \"opentelemetry\"\n");

            // Configure gRPC endpoint
            if let Some(p) = grpc_port {
                if *p > 0 {
                    ctx.sources.push_str(&format!(
                        "[sources.otlp.grpc]\naddress = \"0.0.0.0:{}\"\n",
                        p
                    ));
                } else {
                    eprintln!("Warning: Invalid gRPC port {}, skipping gRPC configuration", p);
                }
            }

            // Configure HTTP endpoint
            if let Some(p) = http_port {
                if *p > 0 {
                    ctx.sources.push_str(&format!(
                        "[sources.otlp.http]\naddress = \"0.0.0.0:{}\"\n",
                        p
                    ));
                } else {
                    eprintln!("Warning: Invalid HTTP port {}, skipping HTTP configuration", p);
                }
            }

            // Verify at least one protocol is enabled
            if grpc_port.is_none() && http_port.is_none() {
                eprintln!("Warning: No OTEL ports configured, at least one should be set");
            }
        }
    }
}
