use anyhow::Result;
use std::env;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn run() -> Result<()> {
    println!("g17 Test\n");

    let log = build_test_http_payload("User login failed", "ERROR", "auth");

    println!("Sending test log...\n");

    let res = send_http(&log);

    match res {
        Ok(_) => {
            println!("✔ Log sent successfully");
            println!("Run 'g17 logs' or 'docker compose logs -f vector' to view pipeline output");
        }
        Err(e) => {
            println!("✖ Failed to send log");
            println!("Error: {}", e);
        }
    }

    Ok(())
}

//////////////////////////////////////////////////////////
// HTTP TEST
//////////////////////////////////////////////////////////

fn send_http(log: &str) -> Result<()> {
    let test_http_port = env::var("G17_TEST_HTTP_PORT").unwrap_or_else(|_| "19001".to_string());
    let endpoint = format!("http://localhost:{}", test_http_port);

    let output = Command::new("curl")
        .args([
            "-sS",
            "-o",
            "/dev/null",
            "-w",
            "%{http_code}",
            "-X", "POST",
            &endpoint,
            "-H", "Content-Type: application/json",
            "-d", log,
        ])
        .output()?;

    let http_code = String::from_utf8_lossy(&output.stdout).trim().to_string();

    if output.status.success() && (http_code == "200" || http_code == "202") {
        Ok(())
    } else {
        anyhow::bail!(
            "Test HTTP request failed (curl_exit={}, status={})",
            output.status.code().unwrap_or(-1),
            http_code
        )
    }
}

fn build_test_http_payload(message: &str, severity: &str, service_name: &str) -> String {
    let timestamp_nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);

    format!(
        r#"{{"message":"{}","severity_text":"{}","service_name":"{}","timestamp":"{}"}}"#,
        escape_json(message),
        escape_json(severity),
        escape_json(service_name),
        timestamp_nanos
    )
}

fn escape_json(value: &str) -> String {
    value.replace('\\', "\\\\").replace('"', "\\\"")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn payload_contains_test_http_shape() {
        let payload = build_test_http_payload("hello", "INFO", "svc");

        assert!(payload.contains("\"message\":\"hello\""));
        assert!(payload.contains("\"severity_text\":\"INFO\""));
        assert!(payload.contains("\"service_name\":\"svc\""));
        assert!(payload.contains("\"timestamp\":\""));
    }
}
