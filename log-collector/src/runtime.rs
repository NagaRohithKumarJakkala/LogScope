use std::process::Command;

fn run_docker(args: &[&str]) -> anyhow::Result<()> {
    let status = Command::new("docker").args(args).status()?;

    if status.success() {
        Ok(())
    } else {
        anyhow::bail!("Command failed: docker {}", args.join(" "))
    }
}

pub fn up() -> anyhow::Result<()> {
    println!("Starting pipeline...");
    run_docker(&["compose", "up", "-d"])
}

pub fn down() -> anyhow::Result<()> {
    println!("Stopping pipeline...");
    run_docker(&["compose", "down"])
}

pub fn logs() -> anyhow::Result<()> {
    println!("Streaming logs...");
    run_docker(&["compose", "logs", "-f", "vector"])
}

pub fn tail() -> anyhow::Result<()> {
    println!("Streaming pipeline logs...\n");
    run_docker(&["compose", "logs", "-f", "vector"])
}
