use crate::config::Source;
use crate::plugins::{SourceContext, SourcePlugin};

pub struct NginxPlugin;

impl SourcePlugin for NginxPlugin {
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
