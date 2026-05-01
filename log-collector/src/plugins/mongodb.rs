use crate::config::{MongoDbMode, Source};
use crate::plugins::{
    prompt_optional_string, prompt_required_string, prompt_u16, SourceContext, SourcePlugin,
};
use anyhow::Result;
use dialoguer::Select;

pub struct MongoDbPlugin;

fn shell_single_quote(value: &str) -> String {
    value.replace('\'', "'\"'\"'")
}

impl SourcePlugin for MongoDbPlugin {
    fn name(&self) -> &'static str {
        "MongoDB"
    }

    fn prompt(&self) -> Result<Source> {
        let mode_options = vec![
            "Local Linux file",
            "Docker container logs",
            "Remote Linux/AWS server logs (SSH)",
        ];

        let mode_idx = Select::new()
            .with_prompt("MongoDB source mode")
            .items(&mode_options)
            .default(0)
            .interact()?;

        match mode_idx {
            0 => {
                let local_path = prompt_required_string("MongoDB log path", "/var/log/mongo/mongo.log")?;
                let service_name = prompt_optional_string("Service name (optional)", Some("mongodb"))?;

                Ok(Source::MongoDb {
                    mode: Some(MongoDbMode::LocalFile),
                    path: Some(local_path.clone()),
                    local_path: Some(local_path),
                    container_name: None,
                    ssh_host: None,
                    ssh_port: None,
                    ssh_user: None,
                    ssh_key_path: None,
                    remote_log_path: None,
                    service_name,
                })
            }
            1 => {
                let container_name = prompt_required_string("MongoDB container name", "mongodb")?;
                let service_name = prompt_optional_string("Service name (optional)", Some("mongodb"))?;

                Ok(Source::MongoDb {
                    mode: Some(MongoDbMode::DockerContainer),
                    path: None,
                    local_path: None,
                    container_name: Some(container_name),
                    ssh_host: None,
                    ssh_port: None,
                    ssh_user: None,
                    ssh_key_path: None,
                    remote_log_path: None,
                    service_name,
                })
            }
            _ => {
                let ssh_host = prompt_required_string("Remote host", "ec2-xx-xx-xx-xx.compute.amazonaws.com")?;
                let ssh_port = prompt_u16("SSH port", 22)?;
                let ssh_user = prompt_required_string("SSH user", "ec2-user")?;
                let ssh_key_path = prompt_optional_string("SSH private key path (optional)", Some("~/.ssh/id_rsa"))?;
                let remote_log_path = prompt_required_string("Remote MongoDB log path", "/var/log/mongo/mongo.log")?;
                let service_name = prompt_optional_string("Service name (optional)", Some("mongodb-remote"))?;

                Ok(Source::MongoDb {
                    mode: Some(MongoDbMode::RemoteSsh),
                    path: None,
                    local_path: None,
                    container_name: None,
                    ssh_host: Some(ssh_host),
                    ssh_port: Some(ssh_port),
                    ssh_user: Some(ssh_user),
                    ssh_key_path,
                    remote_log_path: Some(remote_log_path),
                    service_name,
                })
            }
        }
    }

    fn generate(&self, ctx: &mut SourceContext, source: &Source) {
        if let Source::MongoDb {
            mode,
            path,
            local_path,
            container_name,
            ssh_host,
            ssh_port,
            ssh_user,
            ssh_key_path,
            remote_log_path,
            service_name,
        } = source
        {
            let selected_mode = mode.clone().unwrap_or(MongoDbMode::LocalFile);

            match selected_mode {
                MongoDbMode::LocalFile => {
                    let log_path = local_path
                        .clone()
                        .or_else(|| path.clone())
                        .unwrap_or("/var/log/mongo/mongo.log".into());

                    if log_path.is_empty() {
                        return;
                    }

                    ctx.sources.push_str("\n[sources.mongodb_logs]\n");
                    ctx.sources.push_str("type = \"file\"\n");
                    ctx.sources
                        .push_str(&format!("include = [\"{}\"]\n", log_path));
                    ctx.sources.push_str("read_from = \"end\"\n");

                    if let Some(svc) = service_name {
                        ctx.sources.push_str("\n[transforms.mongodb_logs_enrich]\n");
                        ctx.sources.push_str("type = \"remap\"\n");
                        ctx.sources.push_str("inputs = [\"mongodb_logs\"]\n");
                        ctx.sources.push_str(&format!(
                            "source = '''\n.service_name = \"{}\"\n'''\n",
                            svc
                        ));
                        ctx.legacy_inputs.push("mongodb_logs_enrich");
                    } else {
                        ctx.legacy_inputs.push("mongodb_logs");
                    }
                }
                MongoDbMode::DockerContainer => {
                    let container = container_name.clone().unwrap_or("mongodb".into());
                    let svc = service_name.clone().unwrap_or(container.clone());

                    ctx.sources.push_str("\n[sources.mongodb_docker_logs]\n");
                    ctx.sources.push_str("type = \"docker_logs\"\n");
                    ctx.sources
                        .push_str(&format!("include_containers = [\"{}\"]\n", container));

                    ctx.sources.push_str("\n[transforms.mongodb_docker_logs_enrich]\n");
                    ctx.sources.push_str("type = \"remap\"\n");
                    ctx.sources.push_str("inputs = [\"mongodb_docker_logs\"]\n");
                    ctx.sources.push_str(&format!(
                        "source = '''\n.service_name = \"{}\"\n'''\n",
                        svc
                    ));
                    ctx.legacy_inputs.push("mongodb_docker_logs_enrich");
                }
                MongoDbMode::RemoteSsh => {
                    let host = ssh_host.clone().unwrap_or_default();
                    let user = ssh_user.clone().unwrap_or_default();
                    let port = ssh_port.unwrap_or(22);
                    let log_path = remote_log_path
                        .clone()
                        .unwrap_or("/var/log/mongo/mongo.log".into());

                    if host.is_empty() || user.is_empty() || log_path.is_empty() {
                        return;
                    }

                    let mut ssh_cmd = format!(
                        "ssh -o BatchMode=yes -o ConnectTimeout=5 -p {} ",
                        port
                    );

                    if let Some(key_path) = ssh_key_path {
                        if !key_path.trim().is_empty() {
                            ssh_cmd.push_str(&format!("-i '{}' ", shell_single_quote(key_path)));
                        }
                    }

                    ssh_cmd.push_str(&format!(
                        "{}@{} 'tail -n +1 -F {}'",
                        shell_single_quote(&user),
                        shell_single_quote(&host),
                        shell_single_quote(&log_path)
                    ));

                    ctx.sources.push_str("\n[sources.mongodb_remote_logs]\n");
                    ctx.sources.push_str("type = \"exec\"\n");
                    ctx.sources.push_str("mode = \"streaming\"\n");
                    ctx.sources.push_str(&format!(
                        "command = [\"/bin/sh\", \"-lc\", \"{}\"]\n",
                        ssh_cmd.replace('"', "\\\"")
                    ));

                    let svc = service_name.clone().unwrap_or("mongodb-remote".into());
                    ctx.sources.push_str("\n[transforms.mongodb_remote_logs_enrich]\n");
                    ctx.sources.push_str("type = \"remap\"\n");
                    ctx.sources.push_str("inputs = [\"mongodb_remote_logs\"]\n");
                    ctx.sources.push_str(&format!(
                        "source = '''\n.service_name = \"{}\"\n.mongodb_remote_host = \"{}\"\n'''\n",
                        svc, host
                    ));
                    ctx.legacy_inputs.push("mongodb_remote_logs_enrich");
                }
            }
        }
    }
}
