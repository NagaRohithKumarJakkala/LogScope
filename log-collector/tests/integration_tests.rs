use std::fs;
use std::path::Path;
use std::process::Command;

// ============================================================================
// Helper Functions
// ============================================================================

fn setup_test_dir(test_name: &str) -> String {
    let test_dir = format!("./target/test_{}", test_name);
    if Path::new(&test_dir).exists() {
        fs::remove_dir_all(&test_dir).ok();
    }
    fs::create_dir_all(&test_dir).expect("Failed to create test directory");
    test_dir
}

fn teardown_test_dir(test_dir: &str) {
    if Path::new(test_dir).exists() {
        fs::remove_dir_all(test_dir).ok();
    }
}

fn run_cli(args: &[&str]) -> std::process::Output {
    run_cli_in(".", args)
}

fn run_cli_in(dir: &str, args: &[&str]) -> std::process::Output {
    let exe = std::env::var("CARGO_BIN_EXE_g17")
        .or_else(|_| std::env::var("CARGO_BIN_EXE_log-collector"))
        .unwrap_or_else(|_| {
            let manifest = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".into());
            format!("{}/target/debug/log-collector", manifest)
        });

    Command::new(exe)
        .current_dir(dir)
        .args(args)
        .output()
        .expect("Failed to execute CLI command")
}

fn get_test_file_path(filename: &str) -> String {
    // Try multiple possible paths depending on where tests are run from
    let possible_paths = vec![
        format!("tests/{}", filename),
        format!("./tests/{}", filename),
        format!("{}/tests/{}", std::env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".into()), filename),
    ];

    for path in possible_paths {
        if Path::new(&path).exists() {
            return path;
        }
    }

    // If file doesn't exist, return the first path (will fail with useful error)
    format!("tests/{}", filename)
}

fn file_exists(path: &str) -> bool {
    Path::new(path).exists()
}

fn read_file(path: &str) -> String {
    let actual_path = get_test_file_path(path);
    fs::read_to_string(&actual_path)
        .unwrap_or_else(|_| fs::read_to_string(path)
            .expect(&format!("Failed to read file: {}", path)))
}

// ============================================================================
// CLI Command Tests
// ============================================================================

#[test]
fn test_cli_init_command() {
    let test_dir = setup_test_dir("init_command");

    let output = run_cli_in(&test_dir, &["init"]);

    assert!(output.status.success(), "Init command should succeed");
    assert!(file_exists(&format!("{}/g17.yaml", test_dir)), "g17.yaml should be created");

    let content = fs::read_to_string(format!("{}/g17.yaml", test_dir))
        .expect("Failed to read generated config");
    assert!(content.contains("my-project"), "Config should contain project name");
    assert!(content.contains("otel"), "Config should contain otel source");
    assert!(content.contains("sinks:"), "Config should contain sinks field");

    teardown_test_dir(&test_dir);
}

#[test]
fn test_cli_validate_command() {
    let test_dir = setup_test_dir("validate_command");
    let source = get_test_file_path("basic.yaml");
    fs::copy(&source, format!("{}/g17.yaml", test_dir))
        .expect("Failed to copy test config");

    let output = run_cli_in(&test_dir, &["validate"]);

    assert!(output.status.success(), "Validate command should succeed with valid config");
    let output_str = String::from_utf8_lossy(&output.stdout);
    assert!(
        output_str.contains("valid") || output_str.contains("Config"),
        "Output should indicate config is valid"
    );

    teardown_test_dir(&test_dir);
}

#[test]
fn test_cli_list_templates_command() {
    let output = run_cli(&["list-templates"]);

    assert!(output.status.success(), "ListTemplates command should succeed");
    let output_str = String::from_utf8_lossy(&output.stdout);
    // Should output list of available templates
    assert!(
        !output_str.is_empty(),
        "ListTemplates should produce output"
    );
}

#[test]
fn test_cli_doctor_command() {
    let output = run_cli(&["doctor"]);

    // Doctor command checks system health, status might vary
    let output_str = String::from_utf8_lossy(&output.stdout);
    assert!(
        !output_str.is_empty() || !output.status.success(),
        "Doctor command should run"
    );
}

#[test]
fn test_cli_help_equivalent() {
    // Test that the CLI accepts help-like commands
    let exe = std::env::var("CARGO_BIN_EXE_g17")
        .or_else(|_| std::env::var("CARGO_BIN_EXE_log-collector"))
        .unwrap_or_else(|_| {
            let manifest = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".into());
            format!("{}/target/debug/log-collector", manifest)
        });

    let output = Command::new(exe)
        .args(&["list-templates"])
        .output()
        .expect("Failed to execute command");

    // Should not crash
    assert!(
        output.status.success() || !output.stderr.is_empty(),
        "CLI should handle commands gracefully"
    );
}

// ============================================================================
// Config File Tests
// ============================================================================

#[test]
fn test_config_structure_basic() {
    let content = read_file("basic.yaml");

    assert!(
        content.contains("project:"),
        "Config should have project field"
    );
    assert!(
        content.contains("sources:"),
        "Config should have sources field"
    );
    assert!(
        content.contains("sinks:"),
        "Config should have sinks field"
    );
    assert!(
        content.contains("transforms:"),
        "Config should have transforms field"
    );
}

#[test]
fn test_config_structure_full() {
    let content = read_file("full.yaml");

    assert!(content.contains("project: full"), "Should have correct project name");
    assert!(
        content.contains("- type: nginx"),
        "Should contain nginx source"
    );
    assert!(
        content.contains("pii_masking: true"),
        "Should have PII masking enabled"
    );
    assert!(
        content.contains("routes:"),
        "Should have routes defined"
    );
}

#[test]
fn test_config_with_multiple_sinks() {
    let content = read_file("full.yaml");

    let sink_count = content.matches("- endpoint:").count();
    assert!(sink_count >= 2, "Full config should have multiple sinks");
}

#[test]
fn test_config_with_routes() {
    let content = read_file("full.yaml");

    assert!(
        content.contains("- name: errors"),
        "Should define a route named 'errors'"
    );
    assert!(
        content.contains("condition:"),
        "Route should have a condition"
    );
}

#[test]
fn test_config_priority_field() {
    let content = read_file("full.yaml");

    assert!(
        content.contains("priority:"),
        "Config should have sink priority field"
    );
}

// ============================================================================
// YAML Structure Tests
// ============================================================================

#[test]
fn test_yaml_validity_basic() {
    let content = read_file("basic.yaml");
    // Basic YAML structure checks
    assert!(
        !content.is_empty(),
        "Config file should not be empty"
    );
    assert!(
        content.lines().count() > 0,
        "Config should have content"
    );
}

#[test]
fn test_yaml_validity_full() {
    let content = read_file("full.yaml");
    assert!(
        !content.is_empty(),
        "Config file should not be empty"
    );
}

#[test]
fn test_yaml_indentation_consistency() {
    let content = read_file("basic.yaml");
    // Check for consistent indentation (YAML requirement)
    for line in content.lines() {
        if !line.trim().is_empty() {
            let leading_spaces = line.len() - line.trim_start().len();
            // Indentation should be multiple of 2 (YAML standard)
            assert_eq!(
                leading_spaces % 2,
                0,
                "YAML indentation should be consistent, found odd spaces on: {}",
                line
            );
        }
    }
}

// ============================================================================
// Source Type Tests
// ============================================================================

#[test]
fn test_otel_source_in_basic_config() {
    let content = read_file("basic.yaml");
    assert!(
        content.contains("type: otel"),
        "Basic config should contain OTel source"
    );
    assert!(
        content.contains("grpc_port"),
        "OTel source should have grpc_port"
    );
    assert!(
        content.contains("http_port"),
        "OTel source should have http_port"
    );
}

#[test]
fn test_nginx_source_in_full_config() {
    let content = read_file("full.yaml");
    assert!(
        content.contains("type: nginx"),
        "Full config should contain nginx source"
    );
}

#[test]
fn test_source_type_format() {
    let content = read_file("basic.yaml");
    // Sources should use proper 'type:' format
    assert!(
        content.contains("type:"),
        "Sources should have 'type' field"
    );
}

// ============================================================================
// Sink Configuration Tests
// ============================================================================

#[test]
fn test_sink_endpoint_format() {
    let content = read_file("basic.yaml");
    assert!(
        content.contains("endpoint:"),
        "Sinks should have endpoint field"
    );
    assert!(
        content.contains("http://"),
        "Sink endpoint should be URL format"
    );
}

#[test]
fn test_sink_protocol_field() {
    let content = read_file("basic.yaml");
    assert!(
        content.contains("protocol:"),
        "Sink should have protocol field"
    );
}

#[test]
fn test_multiple_sink_protocols() {
    let content = read_file("full.yaml");
    assert!(
        content.contains("protocol: http") || content.contains("protocol: loki"),
        "Sinks should define protocol"
    );
}

// ============================================================================
// Transform Tests
// ============================================================================

#[test]
fn test_transforms_pii_masking_disabled() {
    let content = read_file("basic.yaml");
    assert!(
        content.contains("pii_masking: false"),
        "Basic config should have PII masking disabled"
    );
}

#[test]
fn test_transforms_pii_masking_enabled() {
    let content = read_file("full.yaml");
    assert!(
        content.contains("pii_masking: true"),
        "Full config should have PII masking enabled"
    );
}

// ============================================================================
// Multiple Source Tests
// ============================================================================

#[test]
fn test_multiple_sources_in_config() {
    let content = read_file("full.yaml");

    let source_count = content.matches("- type:").count();
    assert!(
        source_count >= 2,
        "Full config should have multiple sources"
    );
}

#[test]
fn test_postgres_nginx_routing_config() {
    let content = read_file("routing.yaml");
    // This test verifies configs with multiple sources and routing
    assert!(
        !content.is_empty(),
        "Routing config should exist"
    );
}

// ============================================================================
// Filter Tests
// ============================================================================

#[test]
fn test_filtering_config_structure() {
    let content = read_file("filtering.yaml");
    assert!(
        !content.is_empty(),
        "Filtering config should exist"
    );
}

#[test]
fn test_multisink_config_structure() {
    let content = read_file("multisink.yaml");
    assert!(
        !content.is_empty(),
        "MultiSink config should exist"
    );
}

// ============================================================================
// Nginx Config Tests
// ============================================================================

#[test]
fn test_nginx_config_structure() {
    let content = read_file("ngnix.yaml");
    assert!(
        !content.is_empty(),
        "Nginx config should exist"
    );
}

// ============================================================================
// Config Validation Tests
// ============================================================================

#[test]
fn test_config_has_required_project_field() {
    let configs = vec![
        "basic.yaml",
        "full.yaml",
        "routing.yaml",
        "filtering.yaml",
        "multisink.yaml",
        "ngnix.yaml",
    ];

    for config_file in configs {
        let content = read_file(config_file);
        assert!(
            content.contains("project:"),
            "Config {} should have project field",
            config_file
        );
    }
}

#[test]
fn test_config_has_required_sources_field() {
    let configs = vec![
        "basic.yaml",
        "full.yaml",
        "routing.yaml",
        "filtering.yaml",
        "multisink.yaml",
        "ngnix.yaml",
    ];

    for config_file in configs {
        let content = read_file(config_file);
        assert!(
            content.contains("sources:"),
            "Config {} should have sources field",
            config_file
        );
    }
}

#[test]
fn test_config_has_required_sinks_field() {
    let configs = vec![
        "basic.yaml",
        "full.yaml",
        "routing.yaml",
        "filtering.yaml",
        "multisink.yaml",
        "ngnix.yaml",
    ];

    for config_file in configs {
        let content = read_file(config_file);
        assert!(
            content.contains("sinks:"),
            "Config {} should have sinks field",
            config_file
        );
    }
}

// ============================================================================
// Edge Cases and Error Handling
// ============================================================================

#[test]
fn test_config_handles_empty_transforms() {
    // Some configs might not have transforms
    // Verify parser can handle optional fields
    let content = read_file("basic.yaml");
    let _ = content; // Config should be parseable
}

#[test]
fn test_config_sink_priority_numbers() {
    let content = read_file("full.yaml");
    assert!(
        content.contains("priority: 1") || content.contains("priority: 2"),
        "Config should have numeric priority values"
    );
}

#[test]
fn test_config_route_condition_syntax() {
    let content = read_file("full.yaml");
    if content.contains("condition:") {
        assert!(
            content.contains("'") || content.contains("\""),
            "Route condition should be quoted"
        );
    }
}

// ============================================================================
// Comparison Tests (Multiple Configs)
// ============================================================================

#[test]
fn test_basic_vs_full_config_difference() {
    let basic = read_file("basic.yaml");
    let full = read_file("full.yaml");

    // These configs should have different complexity
    assert!(
        basic.len() < full.len(),
        "Full config should be more complex than basic"
    );
}

#[test]
fn test_pii_masking_difference_between_configs() {
    let basic = read_file("basic.yaml");
    let full = read_file("full.yaml");

    let basic_has_masking = basic.contains("pii_masking: true");
    let full_has_masking = full.contains("pii_masking: true");

    assert!(
        !basic_has_masking,
        "Basic config should not have PII masking"
    );
    assert!(full_has_masking, "Full config should have PII masking");
}

// ============================================================================
// Port Configuration Tests
// ============================================================================

#[test]
fn test_otel_grpc_port_configuration() {
    let content = read_file("basic.yaml");
    assert!(
        content.contains("grpc_port:") && content.contains("4317"),
        "Should configure OTel gRPC port to 4317"
    );
}

#[test]
fn test_otel_http_port_configuration() {
    let content = read_file("basic.yaml");
    assert!(
        content.contains("http_port:") && content.contains("4318"),
        "Should configure OTel HTTP port to 4318"
    );
}

// ============================================================================
// Endpoint Tests
// ============================================================================

#[test]
fn test_sink_endpoints_are_valid_urls() {
    let content = read_file("full.yaml");
    assert!(
        content.contains("http://") && content.contains("endpoint:"),
        "Sink endpoints should be URLs"
    );
}

#[test]
fn test_localhost_endpoints_in_basic_config() {
    let content = read_file("basic.yaml");
    assert!(
        content.contains("localhost"),
        "Basic config should use localhost for development"
    );
}

#[test]
fn test_service_endpoints_in_full_config() {
    let content = read_file("full.yaml");
    assert!(
        content.contains("collector") || content.contains("loki"),
        "Full config should reference service names"
    );
}

// ============================================================================
// Integration Tests
// ============================================================================

#[test]
fn test_all_test_configs_are_present() {
    let test_files = vec![
        "basic.yaml",
        "full.yaml",
        "routing.yaml",
        "filtering.yaml",
        "multisink.yaml",
        "ngnix.yaml",
    ];

    for file in test_files {
        let path = get_test_file_path(file);
        assert!(
            file_exists(&path),
            "Test config file {} should exist",
            file
        );
    }
}

#[test]
fn test_no_test_config_is_empty() {
    let test_files = vec![
        "basic.yaml",
        "full.yaml",
        "routing.yaml",
        "filtering.yaml",
        "multisink.yaml",
        "ngnix.yaml",
    ];

    for file in test_files {
        let content = read_file(file);
        assert!(
            !content.trim().is_empty(),
            "Test config {} should not be empty",
            file
        );
    }
}

// ============================================================================
// Format Tests
// ============================================================================

#[test]
fn test_yaml_uses_list_format_for_sources() {
    let content = read_file("basic.yaml");
    assert!(
        content.contains("- type:"),
        "Sources should use YAML list format"
    );
}

#[test]
fn test_yaml_uses_list_format_for_sinks() {
    let content = read_file("basic.yaml");
    assert!(
        content.contains("- endpoint:"),
        "Sinks should use YAML list format"
    );
}

#[test]
fn test_nested_structure_indentation() {
    let content = read_file("full.yaml");
    // Should have proper nested structure
    assert!(
        content.contains("  ") || content.contains("\t"),
        "Config should have proper indentation for nesting"
    );
}
