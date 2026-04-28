use crate::config::Source;
use crate::plugins::{prompt_optional_string, prompt_required_string, SourceContext, SourcePlugin};
use anyhow::Result;

pub struct NginxPlugin;

impl SourcePlugin for NginxPlugin {
    fn name(&self) -> &'static str {
        "Nginx"
    }

    fn allow_multiple(&self) -> bool {
        false
    }

    fn prompt(&self) -> Result<Source> {
        let access_log = prompt_required_string("Nginx access log path", "/var/log/nginx/access.log")?;
        let error_log = prompt_required_string("Nginx error log path", "/var/log/nginx/error.log")?;
        let service_name = prompt_optional_string("Service name (optional)", None)?;

        Ok(Source::Nginx {
            access_log: Some(access_log),
            error_log: Some(error_log),
            service_name,
        })
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::Nginx {
            access_log,
            error_log,
            service_name,
        } = source
        {
            let access = access_log
                .clone()
                .unwrap_or("/var/log/nginx/access.log".into());

            let error = error_log
                .clone()
                .unwrap_or("/var/log/nginx/error.log".into());

            if let Some(svc) = service_name {
                ctx.sources.push_str("\n[transforms.nginx_enrich]\n");
                ctx.sources.push_str("type = \"remap\"\n");
                ctx.sources.push_str("inputs = [\"nginx_access\", \"nginx_error\"]\n");
                ctx.sources.push_str(&format!("source = '''\n.service_name = \"{}\"\n'''\n", svc));
                ctx.legacy_inputs.push("nginx_enrich");
            } else {
                ctx.legacy_inputs.push("nginx_access");
                ctx.legacy_inputs.push("nginx_error");
            }

            ctx.sources.push_str("\n[sources.nginx_access]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", access));
            ctx.sources.push_str("read_from = \"end\"\n");

            ctx.sources.push_str("\n[sources.nginx_error]\n");
            ctx.sources.push_str("type = \"file\"\n");
            ctx.sources
                .push_str(&format!("include = [\"{}\"]\n", error));
            ctx.sources.push_str("read_from = \"end\"\n");
            let input = ctx.last_transform.unwrap_or("t1_normalize");

            ctx.transforms.push_str(&format!(
                r#"
[transforms.nginx_parse]
type = "remap"
inputs = ["{}"]
source = '''
parsed, err = parse_nginx_log(.message, "combined")

if err == null {{
  . = merge(., parsed)
}}
'''
"#,
                input
            ));

            // update chain
            ctx.last_transform = Some("nginx_parse");
        }
    }
}
