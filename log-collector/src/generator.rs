use crate::config::{Config, Source};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;

//////////////////////////////////////////////////////////
// 🔐 COMPREHENSIVE PII MASKING VRL
// Compliant with: DPDPA 2023 (India), RBI Guidelines, PCI DSS
//////////////////////////////////////////////////////////

fn build_pii_vrl() -> String {
    r#"
body_str = to_string!(.body)

# ==========================================================================
# SECTION 1: IDENTITY NUMBERS
# ==========================================================================

# Aadhaar: 12-digit number starting with 2-9
if match(body_str, r'\d{4}') {
  body_str = replace(body_str, r'\b[2-9]\d{11}\b', "[REDACTED_AADHAAR]")
}

# PAN Card: Format ABCDE1234F (5 letters, 4 digits, 1 letter)
if match(body_str, r'[A-Z]{5}') {
  body_str = replace(body_str, r'\b[A-Z]{5}[0-9]{4}[A-Z]\b', "[REDACTED_PAN]")
}

# Passport: Indian format A1234567 (1 letter + 7 digits)
if match(body_str, r'[A-Z]\d{7}') {
  body_str = replace(body_str, r'\b[A-Z]\d{7}\b', "[REDACTED_PASSPORT]")
}

# Voter ID: Format ABC1234567 (3 letters + 7 digits)
if match(body_str, r'[A-Z]{3}\d{7}') {
  body_str = replace(body_str, r'\b[A-Z]{3}[0-9]{7}\b', "[REDACTED_VOTER_ID]")
}

# ==========================================================================
# SECTION 2: CONTACT DETAILS
# ==========================================================================

# Email addresses + UPI IDs
if contains(body_str, "@") {
  body_str = replace(body_str, r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', "[REDACTED_EMAIL]")
  body_str = replace(body_str, r'[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}', "[REDACTED_UPI]")
}

# Indian phone numbers
if match(body_str, r'\d{10}') {
  body_str = replace(body_str, r'(\+91[\s\-]?)?[6-9]\d{9}\b', "[REDACTED_PHONE]")
}

# Physical addresses
if match(body_str, r'(?i)(flat|house|door|plot|no\.|#)\s*\d') {
  body_str = replace(body_str, r'(?i)(flat|house|door|plot|no\.|#)\s*[\w\-/]+[,\s]+[\w\s]+', "[REDACTED_ADDRESS]")
}

# ==========================================================================
# SECTION 3: FINANCIAL DATA (RBI Guidelines)
# ==========================================================================

if match(body_str, r'(?i)(card|cvv|cvc|account|acc|bank|otp|pin|/)') || match(body_str, r'\d{4}') {
    # Credit/Debit card numbers
    if match(body_str, r'\d{13}') {
      body_str = replace(body_str, r'\b(?:\d[ \-]*?){13,16}\b', "[REDACTED_CC]")
    }

    # CVV
    if match(body_str, r'(?i)(cvv|cvc)') {
      body_str = replace(body_str, r'(?i)(cvv|cvc)\s*[=:]\s*\d{3,4}', "[REDACTED_CVV]")
    }

    # Expiry date
    if contains(body_str, "/") {
      body_str = replace(body_str, r'\b(0[1-9]|1[0-2])\/([0-9]{2}|[0-9]{4})\b', "[REDACTED_EXPIRY]")
    }

    # Bank account numbers
    if match(body_str, r'(?i)(account|acc|bank)') {
      body_str = replace(body_str, r'(?i)(account|acc)\s*(no\.?|number|#)?\s*[=:]?\s*(\d{9,18})', "[REDACTED_ACCOUNT_NO]")
    }

    # OTP + PIN
    if match(body_str, r'(?i)\b(otp|pin)\b') {
      body_str = replace(body_str, r'(?i)(otp|one.?time.?pass(word)?)\s*[=:]\s*\d{4,6}', "[REDACTED_OTP]")
      body_str = replace(body_str, r'(?i)(pin|atm.?pin)\s*[=:]\s*\d{4,6}', "[REDACTED_PIN]")
    }
}

# ==========================================================================
# SECTION 4: AUTHENTICATION & TOKENS
# ==========================================================================

# Passwords
if match(body_str, r'(?i)password') {
  body_str = replace(body_str, r'(?i)(password|passwd|pwd)\s*[=:]\s*\S+', "[REDACTED_PASSWORD]")
}

# JWT + Bearer tokens
if contains(body_str, "eyJ") || match(body_str, r'(?i)bearer') {
  body_str = replace(body_str, r'eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+', "[REDACTED_JWT]")
  body_str = replace(body_str, r'(?i)bearer\s+[A-Za-z0-9\-_\.]+', "[REDACTED_BEARER]")
}

# API keys + secrets
if match(body_str, r'(?i)(api.?key|secret|token)') {
  body_str = replace(body_str, r'(?i)(api.?key|secret|token)\s*[=:]\s*[A-Za-z0-9\-_]{16,}', "[REDACTED_API_KEY]")
}

# OAuth codes
if match(body_str, r'(?i)(code|auth.?code)') {
  body_str = replace(body_str, r'(?i)(code|auth.?code)\s*[=:]\s*[A-Za-z0-9\-_\.]{8,}', "[REDACTED_AUTH_CODE]")
}

# Push tokens
if match(body_str, r'(?i)(fcm|apns|device.?token|push.?token)') {
  body_str = replace(body_str, r'(?i)(fcm|apns|device.?token|push.?token)\s*[=:]\s*[A-Za-z0-9\-_:]{64,}', "[REDACTED_PUSH_TOKEN]")
}

# URL parameters
if contains(body_str, "?") {
  body_str = replace(body_str, r'([?&](token|api_key|password|secret|auth|key|otp|pin)\s*=\s*)[^\s&"]+', "\\1[REDACTED_PARAM]")
}

# Authorization header
if match(body_str, r'(?i)authorization') {
  body_str = replace(body_str, r'(?i)authorization\s*:\s*bearer\s+[A-Za-z0-9\-_\.]+', "[REDACTED_AUTH_HEADER]")
}

# ==========================================================================
# SECTION 5: STRUCTURED FIELD MASKING
# ==========================================================================

if exists(.user_email) { .user_email = "[REDACTED_EMAIL]" }
if exists(.email)      { .email      = "[REDACTED_EMAIL]" }
if exists(.phone)      { .phone      = "[REDACTED_PHONE]" }
if exists(.mobile)     { .mobile     = "[REDACTED_PHONE]" }
if exists(.aadhaar)    { .aadhaar    = "[REDACTED_AADHAAR]" }
if exists(.pan)        { .pan        = "[REDACTED_PAN]" }
if exists(.password)   { .password   = "[REDACTED_PASSWORD]" }
if exists(.token)      { .token      = "[REDACTED_API_KEY]" }
if exists(.upi_id)     { .upi_id     = "[REDACTED_UPI]" }
if exists(.card_no)    { .card_no    = "[REDACTED_CC]" }
if exists(.cvv)        { .cvv        = "[REDACTED_CVV]" }
if exists(.otp)        { .otp        = "[REDACTED_OTP]" }
if exists(.session_id) { .session_id = "[REDACTED_SESSION]" }

# ==========================================================================
# SECTION 6: NETWORK DATA
# ==========================================================================

# IP addresses
if match(body_str, r'\b\d{1,3}(\.\d{1,3}){3}\b') {
  body_str = replace(body_str, r'\b(\d{1,3}\.\d{1,3})\.\d{1,3}\.\d{1,3}\b', "\\1.XXX.XXX")
}

# MAC addresses
if match(body_str, r'(?i)\b[0-9A-F]{2}(:[0-9A-F]{2}){5}\b') {
  body_str = replace(body_str, r'(?i)\b[0-9A-F]{2}(:[0-9A-F]{2}){5}\b', "[REDACTED_MAC]")
}

# Device IDs
if match(body_str, r'(?i)(device_id|device|uuid)') {
  body_str = replace(body_str, r'(?i)(device_id|device|uuid)\s*[=:]\s*[A-Za-z0-9\-_]{6,}', "[REDACTED_DEVICE_ID]")
}

.pii_masked = true
.body = body_str
"#.to_string()
}

//////////////////////////////////////////////////////////
// COMPREHENSIVE T0 FILTER (OTEL)
//////////////////////////////////////////////////////////

fn build_t0_filter_otel_vrl() -> String {
    r#"
# Normalize body first (OTEL can carry message in different fields)
body_content = to_string(.body) ?? to_string(.message) ?? to_string(.msg) ?? to_string(.log) ?? to_string(.text) ?? "unknown"
if body_content == "" {
    body_content = "unknown"
}
.body = body_content

# Normalize timestamp if missing
if !exists(.timestamp) || is_null(.timestamp) {
    if exists(.observed_timestamp) && !is_null(.observed_timestamp) {
        .timestamp = to_string(.observed_timestamp) ?? to_string(to_unix_timestamp(now(), unit: "nanoseconds"))
    } else {
        .timestamp = to_string(to_unix_timestamp(now(), unit: "nanoseconds"))
    }
}

# Drop DEBUG-level events only when provided
severity = upcase(to_string(.severity_text) ?? to_string(.level) ?? "INFO")
if severity == "DEBUG" {
    abort
}

.source_type = "otel"
.category    = "otel-application"

if exists(.trace_id) && to_string!(.trace_id) != "" {
  .signal_type = "trace"
} else {
  .signal_type = "log"
}
"#.to_string()
}

//////////////////////////////////////////////////////////
// COMPREHENSIVE T0 FILTER (LEGACY)
//////////////////////////////////////////////////////////

fn build_t0_filter_legacy_vrl() -> String {
    r#"
# Best-effort extraction for mixed real-world payloads (JSON line, Apache/Nginx text, syslog text)
raw_line = to_string(.message) ?? to_string(.msg) ?? to_string(.log) ?? to_string(.text) ?? to_string(.body) ?? ""

# If a TCP line is JSON text, merge parsed fields into the event first.
if raw_line != "" && match(raw_line, r'^\s*\{') {
  parsed_json, parsed_err = parse_json(raw_line)
  if parsed_err == null && is_object(parsed_json) {
    merged_event, merge_err = merge(., parsed_json)
    if merge_err == null {
      . = merged_event
      raw_line = to_string(.message) ?? to_string(.msg) ?? to_string(.log) ?? to_string(.text) ?? to_string(.body) ?? raw_line
    }
  }
}

raw_line_lc = downcase(raw_line)

# Content-driven detection for common log families
apache_error_match = parse_regex(raw_line, r'^\[(?P<apache_ts>[A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?\s+\d{4})\]\s+\[(?P<apache_tag>[^\]]+)\]') ?? null
nginx_error_match = parse_regex(raw_line, r'^(?P<nginx_ts>\d{4}/\d{2}/\d{2}\s+\d{2}:\d{2}:\d{2})\s+\[(?P<nginx_level>[A-Za-z]+)\]') ?? null
access_match = parse_regex(raw_line, r'^(?P<vhost>\S+)\s+(?P<client_ip>\S+)\s+\S+\s+\S+\s+\[(?P<access_ts>[^\]]+)\]\s+"(?P<request>[^"]*)"\s+(?P<status>\d{3})\s+(?P<bytes>\S+)') ?? null

detected_service = ""

if !is_null(apache_error_match) {
  detected_service = "apache"

  if !exists(.timestamp) || is_null(.timestamp) || (to_string(.timestamp) ?? "") == "" {
    .timestamp = apache_error_match.apache_ts
  }

  if !exists(.level) || is_null(.level) {
    apache_tag_lc = downcase(to_string(apache_error_match.apache_tag))
    if contains(apache_tag_lc, "error") || contains(apache_tag_lc, "crit") {
      .level = "ERROR"
    } else if contains(apache_tag_lc, "warn") {
      .level = "WARN"
    } else if contains(apache_tag_lc, "notice") || contains(apache_tag_lc, "info") {
      .level = "INFO"
    }
  }
}

if !is_null(nginx_error_match) {
  detected_service = "nginx"

  if !exists(.timestamp) || is_null(.timestamp) || (to_string(.timestamp) ?? "") == "" {
    .timestamp = nginx_error_match.nginx_ts
  }

  if !exists(.level) || is_null(.level) {
    .level = upcase(to_string(nginx_error_match.nginx_level))
  }
}

if !is_null(access_match) {
  if detected_service == "" {
    detected_service = "apache"
  }

  if !exists(.timestamp) || is_null(.timestamp) || (to_string(.timestamp) ?? "") == "" {
    .timestamp = access_match.access_ts
  }

  if !exists(.status_code) || is_null(.status_code) {
    .status_code = to_int(access_match.status) ?? 0
  }
}

# Generic severity inference for free-form lines
if (!exists(.level) || is_null(.level)) && raw_line != "" {
  if contains(raw_line_lc, "[error]") || contains(raw_line_lc, ":error]") || contains(raw_line_lc, " error:") {
    .level = "ERROR"
  } else if contains(raw_line_lc, "[warn]") || contains(raw_line_lc, "[warning]") || contains(raw_line_lc, ":warn]") || contains(raw_line_lc, ":warning]") {
    .level = "WARN"
  } else if contains(raw_line_lc, "[notice]") || contains(raw_line_lc, ":notice]") || contains(raw_line_lc, "[info]") {
    .level = "INFO"
  }
}

# Generic access-status extraction (works for malformed request tokens too)
if (!exists(.status_code) || is_null(.status_code)) && raw_line != "" {
  status_match = parse_regex(raw_line, r'"[^"]*"\s+(?P<status>\d{3})(?:\s+|$)') ?? null
  if !is_null(status_match) {
    .status_code = to_int(status_match.status) ?? 0
  }
}

# Broaden the body check using to_string() so the ?? operator works
body_content = to_string(.body) ?? raw_line
if body_content == "" {
    if length(.) == 0 {
       abort
    }
}

# Drop DEBUG-level events only if explicitly marked.
legacy_level = upcase(to_string(.level) ?? to_string(.severity_text) ?? "")
if legacy_level == "DEBUG" {
  abort
}

# Apply standard categorization
.source_type  = "legacy"
.category     = "legacy-application"
.signal_type  = "log"

# Safely map service for structured and unstructured legacy logs
if !exists(.service_name) || is_null(.service_name) || (to_string(.service_name) ?? "") == "" {
  if exists(.service) && !is_null(.service) {
    .service_name = to_string!(.service)
  } else if exists(.appname) && !is_null(.appname) {
    .service_name = to_string!(.appname)
  } else if exists(.program) && !is_null(.program) {
    .service_name = to_string!(.program)
  } else if detected_service != "" {
    .service_name = detected_service
  } else if contains(raw_line_lc, "nginx") {
    .service_name = "nginx"
  } else if contains(raw_line_lc, "apache") || contains(raw_line_lc, "httpd") || match(raw_line, r'^\[[A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}') {
    .service_name = "apache"
  }
}

# Derive severity from status when not already set.
if (!exists(.level) || is_null(.level)) && exists(.status_code) && !is_null(.status_code) {
  code = to_int(.status_code) ?? 0
  if code >= 500 {
    .level = "ERROR"
  } else if code >= 400 {
    .level = "WARN"
  } else if code > 0 {
    .level = "INFO"
  }
}
"#.to_string()
}

//////////////////////////////////////////////////////////
// COMPREHENSIVE T1 NORMALIZATION (5-Tier)
//////////////////////////////////////////////////////////

fn build_t1_normalize_vrl() -> String {
    r#"
# ---------------------------------------------------------------------------
# Tier 1: Identity & Correlation
# ---------------------------------------------------------------------------
# Timestamp resolution
ts = now()
if exists(.timestamp) && !is_null(.timestamp) {
    raw_ts = to_string!(.timestamp)
    parsed_ts = parse_timestamp(raw_ts, "%+") ?? 
         parse_timestamp(raw_ts, "%d/%b/%Y:%H:%M:%S %z") ?? 
         parse_timestamp(raw_ts, "%a %b %d %H:%M:%S%.f %Y") ??
         parse_timestamp(raw_ts, "%Y/%m/%d %H:%M:%S") ??
         parse_timestamp(raw_ts, "%b %d %H:%M:%S") ??
         parse_timestamp(raw_ts, "%Y-%m-%d %H:%M:%S") ?? null
    if !is_null(parsed_ts) {
        ts = parsed_ts
    }
}
.timestamp = to_string(to_unix_timestamp(ts, unit: "nanoseconds") ?? 0)

# Trace & Span IDs
if !exists(.trace_id) || is_null(.trace_id) || to_string!(.trace_id) == "" {
    .trace_id = "none"
} else {
    .trace_id = to_string!(.trace_id)
}

if !exists(.span_id) || is_null(.span_id) || to_string!(.span_id) == "" {
    .span_id = "none"
} else {
    .span_id = to_string!(.span_id)
}

if !exists(.parent_span_id) || is_null(.parent_span_id) || to_string!(.parent_span_id) == "" {
    .parent_span_id = "none"
} else {
    .parent_span_id = to_string!(.parent_span_id)
}

# Service details
if !exists(.service_name) || is_null(.service_name) {
    if exists(.resource.service_name) && !is_null(.resource.service_name) {
        .service_name = to_string!(.resource.service_name)
    } else if exists(.service) && !is_null(.service) {
        .service_name = to_string!(.service)
    } else if exists(.appname) && !is_null(.appname) {
        .service_name = to_string!(.appname)
    } else if exists(.program) && !is_null(.program) {
        .service_name = to_string!(.program)
    } else {
        .service_name = "unknown"
    }
} else {
    .service_name = to_string!(.service_name)
}

if !exists(.service_version) || is_null(.service_version) {
    .service_version = "unknown"
} else {
    .service_version = to_string!(.service_version)
}

# ---------------------------------------------------------------------------
# Tier 2: Classification
# ---------------------------------------------------------------------------
# Severity resolution
if !exists(.severity_text) || is_null(.severity_text) {
    if exists(.level) && !is_null(.level) {
        .severity_text = upcase(to_string!(.level))
    } else {
        .severity_text = "INFO"
    }
} else {
    .severity_text = upcase(to_string!(.severity_text))
}

if !exists(.severity_number) || is_null(.severity_number) {
    if .severity_text == "TRACE" {
        .severity_number = 1
    } else if .severity_text == "DEBUG" {
        .severity_number = 5
    } else if .severity_text == "INFO" {
        .severity_number = 9
    } else if .severity_text == "WARN" || .severity_text == "WARNING" {
        .severity_number = 13
    } else if .severity_text == "ERROR" {
        .severity_number = 17
    } else if .severity_text == "FATAL" {
        .severity_number = 21
    } else {
        .severity_number = 9
    }
} else {
    .severity_number = to_int!(.severity_number)
}

if !exists(.status_code) || is_null(.status_code) {
    .status_code = 0
} else {
    str_val = to_string(.status_code) ?? ""
    if match(str_val, r'^\d+') {
        matched = parse_regex!(str_val, r'^(?P<code>\d+)')
        .status_code = to_int!(matched.code)
    } else {
        .status_code = to_int(.status_code) ?? 0
    }
}

# ---------------------------------------------------------------------------
# Tier 3: Content
# ---------------------------------------------------------------------------
if !exists(.body) || is_null(.body) {
    if exists(.message) && !is_null(.message) {
        .body = to_string!(.message)
    } else if exists(.msg) && !is_null(.msg) {
        .body = to_string!(.msg)
    } else if exists(.log) && !is_null(.log) {
        .body = to_string!(.log)
    } else if exists(.text) && !is_null(.text) {
        .body = to_string!(.text)
    } else {
        .body = "unknown"
    }
} else {
    .body = to_string!(.body)
}

if !exists(.error_class) || is_null(.error_class) {
    .error_class = ""
} else {
    .error_class = to_string!(.error_class)
}

# ---------------------------------------------------------------------------
# Tier 4: Operational Context
# ---------------------------------------------------------------------------
if !exists(.host_name) || is_null(.host_name) {
    .host_name = "unknown"
} else {
    .host_name = to_string!(.host_name)
}

if !exists(.environment) || is_null(.environment) {
    .environment = "unknown"
} else {
    .environment = to_string!(.environment)
}

if !exists(.deployment_id) || is_null(.deployment_id) {
    .deployment_id = "unknown"
} else {
    .deployment_id = to_string!(.deployment_id)
}

if !exists(.duration_ms) || is_null(.duration_ms) {
    .duration_ms = -1.0
} else {
    .duration_ms = to_float(.duration_ms) ?? -1.0
}

# ---------------------------------------------------------------------------
# Tier 5: Pipeline Metadata
# ---------------------------------------------------------------------------
.pipeline_ts = to_string(to_unix_timestamp(now(), unit: "nanoseconds"))
.pii_masked = false

# Cleanup
del(.resource)
del(.service)
del(.level)
del(.message)
del(.msg)
del(.log)
del(.text)
"#.to_string()
}

//////////////////////////////////////////////////////////
// VECTOR CONFIG GENERATION
//////////////////////////////////////////////////////////

pub fn generate_vector_config(cfg: &Config) -> anyhow::Result<()> {
    let mut out = String::new();
    let vm_monitoring = cfg.vm_monitoring.as_ref().filter(|m| m.enabled);

    // Get buffer/batch settings with defaults
    let max_size = cfg.buffer.as_ref()
        .and_then(|b| b.max_size_mb)
        .unwrap_or(256) as u64 * 1024 * 1024;
    let max_size = std::cmp::max(max_size, 268_435_488);
    
    let max_events = cfg.buffer.as_ref()
        .and_then(|b| b.max_events)
        .unwrap_or(50);
    
    let timeout_secs = cfg.buffer.as_ref()
        .and_then(|b| b.timeout_secs)
        .unwrap_or(1);
    
    let retry_attempts = cfg.buffer.as_ref()
        .and_then(|b| b.retry_attempts)
        .unwrap_or(10);
    
    let retry_backoff = cfg.buffer.as_ref()
        .and_then(|b| b.retry_backoff_secs)
        .unwrap_or(1);

    out.push_str("# =============================================================================\n");
    out.push_str("# Vector Edge Agent - Auto-generated by g17\n");
    out.push_str("# Sprint 1: Data Acquiring Layer\n");
    out.push_str("# =============================================================================\n\n");

    ////////////////////////////////////////////////////////
    // API CONFIGURATION
    ////////////////////////////////////////////////////////
    out.push_str("[api]\n");
    out.push_str("enabled    = true\n");
    out.push_str("address    = \"0.0.0.0:8686\"\n");
    out.push_str("playground = false\n\n");

    ////////////////////////////////////////////////////////
    // SOURCES
    ////////////////////////////////////////////////////////
    out.push_str("# =============================================================================\n");
    out.push_str("# SOURCES\n");
    out.push_str("# =============================================================================\n\n");

    use crate::plugins::{SourceContext, dispatch};

    let mut ctx = SourceContext::new();

    for source in &cfg.sources {
        let plugin = dispatch(source);
        plugin.generate(&mut ctx, source);
    }

    // merge generated sources
    out.push_str(&ctx.sources);

    // Internal metrics source
    out.push_str("[sources.internal_metrics]\n");
    out.push_str("type = \"internal_metrics\"\n\n");

    // Always include a local HTTP source used by `g17 test` for smoke testing.
    out.push_str("[sources.g17_test_http]\n");
    out.push_str("type = \"http_server\"\n");
    out.push_str("address = \"0.0.0.0:9000\"\n");
    out.push_str("decoding.codec = \"json\"\n\n");

    ctx.legacy_inputs.push("g17_test_http");

    if let Some(vm_cfg) = vm_monitoring {
        let interval_secs = vm_cfg.heartbeat_interval_secs.unwrap_or(30);
        out.push_str("[sources.vm_heartbeat]\n");
        out.push_str("type = \"exec\"\n");
        out.push_str("mode = \"scheduled\"\n");
        out.push_str("command = [\"/bin/sh\", \"-lc\", \"echo '{\\\"event_type\\\":\\\"vm_heartbeat\\\",\\\"status\\\":\\\"up\\\"}'\"]\n");
        out.push_str(&format!("scheduled.exec_interval_secs = {}\n", interval_secs));
        out.push_str("decoding.codec = \"json\"\n\n");

        ctx.legacy_inputs.push("vm_heartbeat");
    }

    // replace old variables
    let legacy_inputs = ctx.legacy_inputs;

    ////////////////////////////////////////////////////////
    // T0 FILTER
    ////////////////////////////////////////////////////////
    out.push_str("# =============================================================================\n");
    out.push_str("# TRANSFORMS\n");
    out.push_str("# =============================================================================\n\n");

    let mut t0_outputs: Vec<&str> = Vec::new();

    if !ctx.otel_inputs.is_empty() {
        t0_outputs.push("t0_filter_otel");

        // Add OTLP metrics stream as consumed (not normalized) to avoid
        // "Source \"otlp.metrics\" has no consumers" warnings.
        out.push_str(
            "[sinks.otlp_metrics_console]\n\
             type = \"console\"\n\
             inputs = [\"otlp.metrics\"]\n\
             encoding.codec = \"json\"\n\n"
        );

        out.push_str(
            "[sinks.otlp_traces_console]\n\
             type = \"console\"\n\
             inputs = [\"otlp.traces\"]\n\
             encoding.codec = \"json\"\n\n"
        );

        let inputs = ctx
            .otel_inputs
            .iter()
            .map(|s| format!("\"{}\"", s))
            .collect::<Vec<_>>()
            .join(", ");

        let vrl = build_t0_filter_otel_vrl();
        out.push_str(&format!(
            "[transforms.t0_filter_otel]\n\
             type = \"remap\"\n\
             inputs = [{}]\n\
             drop_on_abort = true\n\
             reroute_dropped = false\n\
             source = '''{}\n'''\n\n",
            inputs, vrl
        ));
    }

    if !legacy_inputs.is_empty() {
        t0_outputs.push("t0_filter_legacy");

        let inputs = legacy_inputs
            .iter()
            .map(|s| format!("\"{}\"", s))
            .collect::<Vec<_>>()
            .join(", ");

        let vrl = build_t0_filter_legacy_vrl();
        out.push_str(&format!(
            "[transforms.t0_filter_legacy]\n\
             type = \"remap\"\n\
             inputs = [{}]\n\
             drop_on_abort = true\n\
             reroute_dropped = false\n\
             source = '''{}\n'''\n\n",
            inputs, vrl
        ));
    }

    ////////////////////////////////////////////////////////
    // T1 NORMALIZE
    ////////////////////////////////////////////////////////
    let t1_inputs = t0_outputs
        .iter()
        .map(|s| format!("\"{}\"", s))
        .collect::<Vec<_>>()
        .join(", ");

    let vrl = build_t1_normalize_vrl();
    out.push_str(&format!(
        "[transforms.t1_normalize]\n\
         type = \"remap\"\n\
         inputs = [{}]\n\
         source = '''{}\n'''\n\n",
        t1_inputs, vrl
    ));

    ////////////////////////////////////////////////////////
    // T2 PII MASKING
    ////////////////////////////////////////////////////////

    out.push_str(&ctx.transforms);

    // THEN compute last stage
    let mut last_stage = "t1_normalize";

    if let Some(t) = ctx.last_transform {
        last_stage = t;
    }

    if let Some(transforms) = &cfg.transforms {
        if transforms.pii_masking {
            let pii_vrl = build_pii_vrl();

            out.push_str(&format!(
                "[transforms.t2_masking]\n\
                 type = \"remap\"\n\
                 inputs = [\"{}\"]\n\
                 source = '''{}\n'''\n\n",
                last_stage, pii_vrl
            ));

            last_stage = "t2_masking";
        }
    }

    if let Some(vm_cfg) = vm_monitoring {
        let interval_secs = vm_cfg.heartbeat_interval_secs.unwrap_or(30);
        let vm_id_env = vm_cfg.vm_id_env_var.as_deref().unwrap_or("VM_ID");
        let vm_id_default = vm_cfg.vm_id_default.as_deref().unwrap_or("unknown-vm");
        let vm_env = vm_cfg
            .environment_env_var
            .as_deref()
            .unwrap_or("VM_ENV");
        let vm_env_default = vm_cfg
            .environment_default
            .as_deref()
            .unwrap_or("prod");

        out.push_str(&format!(
            "[transforms.vm_enrichment]\n\
             type = \"remap\"\n\
             inputs = [\"{}\"]\n\
             source = '''\n\
             is_vm_heartbeat = false\n\
             if exists(.event_type) && !is_null(.event_type) && to_string!(.event_type) == \"vm_heartbeat\" {{\n\
                 is_vm_heartbeat = true\n\
             }} else if exists(.command) && !is_null(.command) && contains(to_string!(.command), \"vm_heartbeat\") {{\n\
                 is_vm_heartbeat = true\n\
             }}\n\
             \n\
             if !exists(.event_type) || is_null(.event_type) {{\n\
                 .event_type = \"log\"\n\
             }}\n\
             vm_id_from_env = get_env_var(\"{}\") ?? \"\"\n\
             vm_env_from_env = get_env_var(\"{}\") ?? \"{}\"\n\
             \n\
             if is_vm_heartbeat {{\n\
                 if vm_id_from_env != \"\" {{\n\
                     .vm_id = vm_id_from_env\n\
                 }} else if exists(.host) && !is_null(.host) && to_string!(.host) != \"\" {{\n\
                     .vm_id = to_string!(.host)\n\
                 }} else {{\n\
                     .vm_id = get_hostname!()\n\
                 }}\n\
                 \n\
                 .service_name = \"vm-heartbeat\"\n\
                 .body = \"vm_heartbeat\"\n\
                 .severity_text = \"INFO\"\n\
                 .severity = \"info\"\n\
                 .status_code = 0\n\
                 .host_name = to_string!(.vm_id)\n\
             }} else {{\n\
                 if vm_id_from_env != \"\" {{\n\
                     .vm_id = vm_id_from_env\n\
                 }} else {{\n\
                     .vm_id = \"{}\"\n\
                 }}\n\
                 if !exists(.host_name) || is_null(.host_name) || to_string!(.host_name) == \"unknown\" {{\n\
                     .host_name = get_hostname!()\n\
                 }}\n\
             }}\n\
             \n\
             if !exists(.environment) || is_null(.environment) || to_string!(.environment) == \"unknown\" {{\n\
                 .environment = vm_env_from_env\n\
             }}\n\
             .vm_heartbeat_interval_secs = {}\n\
             '''\n\n",
            last_stage,
            vm_id_env,
            vm_env,
            vm_env_default,
            vm_id_default,
            interval_secs,
        ));

        last_stage = "vm_enrichment";
    }

    ////////////////////////////////////////////////////////
    // DYNAMIC ROUTING
    ////////////////////////////////////////////////////////

    let mut route_outputs = Vec::new();

    if let Some(routes) = &cfg.routes {
        out.push_str(&format!(
            "[transforms.router]\n\
             type = \"route\"\n\
             inputs = [\"{}\"]\n\n",
            last_stage
        ));

        for route in routes {
            out.push_str(&format!(
                "[transforms.router.route.{}]\n\
                 type = \"vrl\"\n\
                 source = '''\n\
                 {}\n\
                 '''\n\n",
                route.name, route.condition
            ));

            route_outputs.push(route.name.clone());
        }
    }

    ////////////////////////////////////////////////////////
    // SINKS
    ////////////////////////////////////////////////////////
    out.push_str("# =============================================================================\n");
    out.push_str("# SINKS\n");
    out.push_str("# =============================================================================\n\n");

    let mut sinks = cfg.sinks.clone();
    sinks.sort_by_key(|s| s.priority.unwrap_or(100));
    
    for (i, sink) in sinks.iter().enumerate() {
        let protocol = sink.protocol.as_deref().unwrap_or("http");

        // default input is last_stage
        let mut input_stage = last_stage.to_string();

        // if routing exists
        if let Some(route_name) = &sink.route {
            input_stage = format!("router.{}", route_name);
        }

        ////////////////////////////////////////////////////////
        // PER-SINK FILTER
        ////////////////////////////////////////////////////////
        if let Some(filter_expr) = &sink.filter {
            let filter_name = format!("filter_{}", i);

            out.push_str(&format!(
                "[transforms.{}]\n\
                 type = \"remap\"\n\
                 inputs = [\"{}\"]\n\
                 source = '''\n\
                 if !({}) {{\n\
                   abort\n\
                 }}\n\
                 '''\n\n",
                filter_name, input_stage, filter_expr
            ));

            input_stage = filter_name;
        }

        ////////////////////////////////////////////////////////
        // SINK
        ////////////////////////////////////////////////////////

        match protocol {
            "http" => {
                out.push_str(&format!(
                    "[sinks.http_{}]\n\
                     type = \"http\"\n\
                     inputs = [\"{}\"]\n\
                     uri = \"{}\"\n\
                     method = \"post\"\n\
                     encoding.codec = \"json\"\n\n",
                    i, input_stage, sink.endpoint
                ));

                // TLS configuration
                if let Some(tls_config) = &sink.tls {
                    if tls_config.enabled.unwrap_or(false) {
                        out.push_str(&format!("[sinks.http_{}.tls]\n", i));
                        
                        if let Some(verify) = tls_config.verify_certificate {
                            out.push_str(&format!("verify_certificate = {}\n", verify));
                        }
                        
                        if let Some(ca_file) = &tls_config.ca_file {
                            out.push_str(&format!("ca_file = \"{}\"\n", ca_file));
                        }
                        
                        if let Some(crt_file) = &tls_config.crt_file {
                            out.push_str(&format!("crt_file = \"{}\"\n", crt_file));
                        }
                        
                        if let Some(key_file) = &tls_config.key_file {
                            out.push_str(&format!("key_file = \"{}\"\n", key_file));
                        }
                        
                        if let Some(key_pass) = &tls_config.key_pass {
                            out.push_str(&format!("key_pass = \"{}\"\n", key_pass));
                        }
                        
                        out.push_str("\n");
                    }
                }

                // Buffer configuration
                out.push_str(&format!(
                    "[sinks.http_{}.buffer]\n\
                     type = \"disk\"\n\
                     max_size = {}\n\
                     when_full = \"block\"\n\n",
                    i, max_size
                ));

                // Batch configuration
                out.push_str(&format!(
                    "[sinks.http_{}.batch]\n\
                     max_events = {}\n\
                     timeout_secs = {}\n\n",
                    i, max_events, timeout_secs
                ));

                // Request configuration
                out.push_str(&format!(
                    "[sinks.http_{}.request]\n\
                     in_flight_limit = 5\n\
                     retry_attempts = {}\n\
                     retry_initial_backoff_secs = {}\n\
                     retry_max_duration_secs = 60\n\
                     timeout_secs = 3\n\n",
                    i, retry_attempts, retry_backoff
                ));
            }

            "loki" => {
                out.push_str(&format!(
                    "[sinks.loki_{}]\n\
                     type = \"loki\"\n\
                     inputs = [\"{}\"]\n\
                     endpoint = \"{}\"\n\
                     encoding.codec = \"json\"\n\n",
                    i, input_stage, sink.endpoint
                ));

                // TLS configuration
                if let Some(tls_config) = &sink.tls {
                    if tls_config.enabled.unwrap_or(false) {
                        out.push_str(&format!("[sinks.loki_{}.tls]\n", i));
                        
                        if let Some(verify) = tls_config.verify_certificate {
                            out.push_str(&format!("verify_certificate = {}\n", verify));
                        }
                        
                        if let Some(ca_file) = &tls_config.ca_file {
                            out.push_str(&format!("ca_file = \"{}\"\n", ca_file));
                        }
                        
                        if let Some(crt_file) = &tls_config.crt_file {
                            out.push_str(&format!("crt_file = \"{}\"\n", crt_file));
                        }
                        
                        if let Some(key_file) = &tls_config.key_file {
                            out.push_str(&format!("key_file = \"{}\"\n", key_file));
                        }
                        
                        if let Some(key_pass) = &tls_config.key_pass {
                            out.push_str(&format!("key_pass = \"{}\"\n", key_pass));
                        }
                        
                        out.push_str("\n");
                    }
                }

                // Buffer configuration
                out.push_str(&format!(
                    "[sinks.loki_{}.buffer]\n\
                     type = \"disk\"\n\
                     max_size = {}\n\
                     when_full = \"block\"\n\n",
                    i, max_size
                ));

                // Batch configuration
                out.push_str(&format!(
                    "[sinks.loki_{}.batch]\n\
                     max_events = {}\n\
                     timeout_secs = {}\n\n",
                    i, max_events, timeout_secs
                ));
            }

            "socket" => {
                out.push_str(&format!(
                    "[sinks.socket_{}]\n\
                     type = \"socket\"\n\
                     inputs = [\"{}\"]\n\
                     address = \"{}\"\n\
                     mode = \"tcp\"\n\
                     encoding.codec = \"json\"\n\n",
                    i, input_stage, sink.endpoint
                ));

                // TLS configuration
                if let Some(tls_config) = &sink.tls {
                    if tls_config.enabled.unwrap_or(false) {
                        out.push_str(&format!("[sinks.socket_{}.tls]\n", i));
                        
                        if let Some(verify) = tls_config.verify_certificate {
                            out.push_str(&format!("verify_certificate = {}\n", verify));
                        }
                        
                        if let Some(ca_file) = &tls_config.ca_file {
                            out.push_str(&format!("ca_file = \"{}\"\n", ca_file));
                        }
                        
                        if let Some(crt_file) = &tls_config.crt_file {
                            out.push_str(&format!("crt_file = \"{}\"\n", crt_file));
                        }
                        
                        if let Some(key_file) = &tls_config.key_file {
                            out.push_str(&format!("key_file = \"{}\"\n", key_file));
                        }
                        
                        if let Some(key_pass) = &tls_config.key_pass {
                            out.push_str(&format!("key_pass = \"{}\"\n", key_pass));
                        }
                        
                        out.push_str("\n");
                    }
                }

                // Buffer configuration
                out.push_str(&format!(
                    "[sinks.socket_{}.buffer]\n\
                     type = \"disk\"\n\
                     max_size = {}\n\
                     when_full = \"block\"\n\n",
                    i, max_size
                ));

                // Batch configuration
                out.push_str(&format!(
                    "[sinks.socket_{}.batch]\n\
                     max_events = {}\n\
                     timeout_secs = {}\n\n",
                    i, max_events, timeout_secs
                ));
            }

            "console" => {
                out.push_str(&format!(
                    "[sinks.console_{}]\n\
                     type = \"console\"\n\
                     inputs = [\"{}\"]\n\
                     encoding.codec = \"json\"\n\n",
                    i, input_stage
                ));
            }

            _ => {
                eprintln!("Unknown sink protocol: {}", protocol);
            }
        }
    }

    // Add console debug sink
    out.push_str(&format!(
        "[sinks.console_debug]\n\
         type = \"console\"\n\
         inputs = [\"{}\"]\n\
         encoding.codec = \"json\"\n\n",
        last_stage
    ));

    // Add prometheus metrics sink
    out.push_str(
        "[sinks.prometheus]\n\
         type = \"prometheus_exporter\"\n\
         inputs = [\"internal_metrics\"]\n\
         address = \"0.0.0.0:9598\"\n"
    );

    fs::write("vector.toml", out)?;
    Ok(())
}

//////////////////////////////////////////////////////////
// 🐳 DOCKER COMPOSE
//////////////////////////////////////////////////////////

pub fn generate_docker_compose(cfg: &Config) -> anyhow::Result<()> {
    fn host_port_for(container_port: u16) -> u16 {
        match container_port {
            // Keep generated host ports in the 150xx range.
            5140 => 15140,
            8686 => 15018,
            _ => container_port,
        }
    }

    let mut ports = BTreeSet::new();
    let mut volumes = vec![
        "            - ./vector.toml:/etc/vector/vector.toml:ro".to_string(),
        "            - ./buffers:/var/lib/vector/buffer".to_string(),
        "            - ./demo:/demo".to_string(),
    ];

    ports.insert("\"15018:8686\"".to_string());
    // Always expose test HTTP ingress used by `g17 test`.
    ports.insert("\"15017:9000\"".to_string());

    for source in &cfg.sources {
        match source {
            Source::OTel {
                grpc_port,
                http_port,
            } => {
                if let Some(port) = grpc_port {
                    ports.insert(format!("\"{}:{}\"", host_port_for(*port), port));
                }
                if let Some(port) = http_port {
                    ports.insert(format!("\"{}:{}\"", host_port_for(*port), port));
                }
            }
            Source::Syslog { port, .. } => {
                ports.insert(format!("\"{}:{}\"", host_port_for(*port), port));
            }
            Source::Nginx {
                access_log,
                error_log,
                ..
            } => {
                for path in [access_log.as_deref(), error_log.as_deref()]
                    .into_iter()
                    .flatten()
                {
                    let (host_path, container_path) = file_source_mount(path);
                    let vol = format!("            - {}:{}:ro", host_path, container_path);
                    if !volumes.iter().any(|v| v == &vol) {
                        volumes.push(vol);
                    }
                }
            }
            Source::File { path, read_from: _, .. } => {
                if !path.starts_with("/demo") {
                    let (host_path, container_path) = file_source_mount(path);

                    let vol = format!("            - {}:{}:ro", host_path, container_path);
                    if !volumes.iter().any(|v| v == &vol) {
                        volumes.push(vol);
                    }
                }
            }
            _ => {}
        }
    }

    let ports_yaml = ports
        .iter()
        .map(|p| format!("          - {}", p))
        .collect::<Vec<_>>()
        .join("\n");

    let has_tls_sink = cfg
        .sinks
        .iter()
        .any(|sink| sink.tls.as_ref().and_then(|tls| tls.enabled).unwrap_or(false));
    if has_tls_sink {
        if !volumes.iter().any(|v| v.contains("certs")) {
            volumes.push("            - ./certs:/etc/vector/certs:ro".to_string());
        }
    }

    let volumes_yaml = volumes.join("\n");

    // Get resource limits with defaults
    let cpus = cfg.resources.as_ref()
        .and_then(|r| r.cpus.as_ref())
        .map(|s| s.as_str())
        .unwrap_or("2.0");
    
    let memory = cfg.resources.as_ref()
        .and_then(|r| r.memory.as_ref())
        .map(|s| s.as_str())
        .unwrap_or("512M");

    let cert_init_service = if has_tls_sink {
        r#"
    cert-init:
        image: alpine:3.20
        working_dir: /work
        volumes:
            - ./:/work
        command:
            - /bin/sh
            - -lc
            - >
              if [ "${AUTO_GENERATE_CERTS:-true}" = "true" ]; then
                if [ -f ./generate-certs.sh ]; then
                  sh ./generate-certs.sh ./certs;
                elif [ -f ./certs/generate-certs.sh ]; then
                  sh ./certs/generate-certs.sh ./certs;
                else
                  echo "[g17] cert generator script not found";
                  exit 1;
                fi;
              else
                echo "[g17] AUTO_GENERATE_CERTS=false, skipping cert generation";
              fi
        restart: "no"
"#
    } else {
        ""
    };

    let vector_depends_on = if has_tls_sink {
        "        depends_on:\n            cert-init:\n                condition: service_completed_successfully\n"
    } else {
        ""
    };

    let content = format!(
        r#"
services:
{cert_init_service}    vector:
        image: timberio/vector:latest-alpine
{vector_depends_on}        volumes:
{volumes}
        extra_hosts:
            - "host.docker.internal:host-gateway"
        ports:
{ports}
        command:
            - "--config"
            - "/etc/vector/vector.toml"
        deploy:
            resources:
                limits:
                    cpus: "{cpus}"
                    memory: {memory}
        restart: unless-stopped
        "#,
        cert_init_service = cert_init_service,
        vector_depends_on = vector_depends_on,
        volumes = volumes_yaml,
        ports = ports_yaml,
        cpus = cpus,
        memory = memory
    );

    fs::write("docker-compose.yml", content)?;
    Ok(())
}

fn file_source_mount(path: &str) -> (String, String) {
    let source_path = Path::new(path);

    if let Some(parent) = source_path.parent() {
        if !parent.as_os_str().is_empty() && parent != Path::new(".") {
            let host_mount = parent.to_string_lossy().into_owned();
            let container_mount = if source_path.is_absolute() {
                parent.to_string_lossy().into_owned()
            } else {
                let relative_parent = parent
                    .strip_prefix(".")
                    .unwrap_or(parent)
                    .to_string_lossy()
                    .into_owned();
                PathBuf::from("/")
                    .join(relative_parent)
                    .to_string_lossy()
                    .into_owned()
            };

            return (host_mount, container_mount);
        }
    }

    if source_path.is_absolute() {
        (path.to_string(), path.to_string())
    } else {
        let rel = path.trim_start_matches("./").trim_start_matches('/');
        (format!("./{}", rel), format!("/{}", rel))
    }
}

#[cfg(test)]
mod tests {
    use super::file_source_mount;

    #[test]
    fn mounts_parent_directory_for_globbed_relative_files() {
        assert_eq!(
            file_source_mount("./target/debug/*.log"),
            ("./target/debug".to_string(), "/target/debug".to_string())
        );
    }

    #[test]
    fn keeps_single_relative_file_mount() {
        assert_eq!(
            file_source_mount("app.log"),
            ("./app.log".to_string(), "/app.log".to_string())
        );
    }
}

//////////////////////////////////////////////////////////
// 🌱 ENV FILE
//////////////////////////////////////////////////////////

pub fn generate_env(cfg: &Config) -> anyhow::Result<()> {
    let mut env = String::new();

    env.push_str("# Auto-generated by g17\n\n");

    for source in &cfg.sources {
        match source {
            Source::OTel {
                grpc_port,
                http_port,
            } => {
                if let Some(p) = grpc_port {
                    env.push_str(&format!("GRPC_PORT={}\n", p));
                }
                if let Some(p) = http_port {
                    env.push_str(&format!("HTTP_PORT={}\n", p));
                }
            }
            Source::Syslog { port, .. } => {
                env.push_str(&format!("SYSLOG_PORT={}\n", port));
            }
            _ => {}
        }
    }

    for (i, sink) in cfg.sinks.iter().enumerate() {
        env.push_str(&format!("SINK_{}={}\n", i, sink.endpoint));
    }

    let has_tls_sink = cfg
        .sinks
        .iter()
        .any(|sink| sink.tls.as_ref().and_then(|tls| tls.enabled).unwrap_or(false));
    if has_tls_sink {
        env.push_str("AUTO_GENERATE_CERTS=true\n");
    }

    if let Some(vm_cfg) = cfg.vm_monitoring.as_ref().filter(|m| m.enabled) {
        env.push_str("\n# VM heartbeat identity\n");
        env.push_str(&format!(
            "{}={}\n",
            vm_cfg.vm_id_env_var.as_deref().unwrap_or("VM_ID"),
            vm_cfg.vm_id_default.as_deref().unwrap_or("unknown-vm")
        ));
        env.push_str(&format!(
            "{}={}\n",
            vm_cfg.environment_env_var.as_deref().unwrap_or("VM_ENV"),
            vm_cfg.environment_default.as_deref().unwrap_or("prod")
        ));
    }

    fs::write(".env", env)?;
    Ok(())
}

pub fn generate_tls_assets_script(cfg: &Config) -> anyhow::Result<()> {
        let has_tls_sink = cfg
                .sinks
                .iter()
                .any(|sink| sink.tls.as_ref().and_then(|tls| tls.enabled).unwrap_or(false));

        if !has_tls_sink {
                return Ok(());
        }

        let has_mtls_sink = cfg.sinks.iter().any(|sink| {
                let tls = match &sink.tls {
                        Some(tls) if tls.enabled.unwrap_or(false) => tls,
                        _ => return false,
                };

                tls.crt_file.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
                        && tls.key_file.as_ref().map(|v| !v.trim().is_empty()).unwrap_or(false)
        });

        let default_host = cfg
                .sinks
                .iter()
                .find_map(|sink| extract_sink_host(&sink.endpoint))
                .unwrap_or_else(|| "localhost".to_string());

        let _ = fs::create_dir_all("certs");

        let script = format!(
                r#"#!/usr/bin/env sh
set -eu

CERT_DIR="${{1:-./certs}}"
CERT_HOST="${{CERT_HOST:-{default_host}}}"
CERT_DAYS="${{CERT_DAYS:-825}}"
MTLS_ENABLED="${{MTLS_ENABLED:-{mtls_enabled}}}"

mkdir -p "$CERT_DIR"

echo "[g17] generating CA in $CERT_DIR"
openssl genrsa -out "$CERT_DIR/ca.key" 4096
openssl req -x509 -new -nodes \
    -key "$CERT_DIR/ca.key" \
    -sha256 \
    -days "$CERT_DAYS" \
    -subj "/CN=g17-local-ca" \
    -out "$CERT_DIR/ca.crt"

echo "[g17] generating server certificate for $CERT_HOST"
openssl genrsa -out "$CERT_DIR/server.key" 2048
openssl req -new \
    -key "$CERT_DIR/server.key" \
    -subj "/CN=$CERT_HOST" \
    -out "$CERT_DIR/server.csr"

SAN_TYPE="DNS"
if echo "$CERT_HOST" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$'; then
    SAN_TYPE="IP"
fi

cat > "$CERT_DIR/server.ext" <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=$SAN_TYPE:$CERT_HOST
EOF

openssl x509 -req \
    -in "$CERT_DIR/server.csr" \
    -CA "$CERT_DIR/ca.crt" \
    -CAkey "$CERT_DIR/ca.key" \
    -CAcreateserial \
    -out "$CERT_DIR/server.crt" \
    -days "$CERT_DAYS" \
    -sha256 \
    -extfile "$CERT_DIR/server.ext"

if [ "$MTLS_ENABLED" = "true" ]; then
    echo "[g17] mTLS enabled: generating client cert/key"
    openssl genrsa -out "$CERT_DIR/client.key" 2048
    openssl req -new \
        -key "$CERT_DIR/client.key" \
        -subj "/CN=g17-client" \
        -out "$CERT_DIR/client.csr"

    cat > "$CERT_DIR/client.ext" <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
EOF

    openssl x509 -req \
        -in "$CERT_DIR/client.csr" \
        -CA "$CERT_DIR/ca.crt" \
        -CAkey "$CERT_DIR/ca.key" \
        -CAcreateserial \
        -out "$CERT_DIR/client.crt" \
        -days "$CERT_DAYS" \
        -sha256 \
        -extfile "$CERT_DIR/client.ext"

    chmod 600 "$CERT_DIR/client.key"
fi

chmod 600 "$CERT_DIR/ca.key" "$CERT_DIR/server.key"
rm -f "$CERT_DIR/server.csr" "$CERT_DIR/server.ext" "$CERT_DIR/client.csr" "$CERT_DIR/client.ext"

echo "[g17] done"
echo "  CA:      $CERT_DIR/ca.crt"
echo "  Server:  $CERT_DIR/server.crt"
if [ "$MTLS_ENABLED" = "true" ]; then
    echo "  Client:  $CERT_DIR/client.crt"
    echo "  Key:     $CERT_DIR/client.key"
fi
"#,
                default_host = default_host,
                mtls_enabled = if has_mtls_sink { "true" } else { "false" },
        );

        let mut wrote = false;
        let mut last_err: Option<std::io::Error> = None;

        for path in ["certs/generate-certs.sh", "generate-certs.sh"] {
            match fs::write(path, &script) {
                Ok(()) => {
                    #[cfg(unix)]
                    {
                        let perms = fs::Permissions::from_mode(0o755);
                        fs::set_permissions(path, perms)?;
                    }
                    wrote = true;
                    break;
                }
                Err(err) => {
                    last_err = Some(err);
                }
            }
        }

        if wrote {
            Ok(())
        } else {
            Err(last_err
                .map(anyhow::Error::from)
                .unwrap_or_else(|| anyhow::anyhow!("failed to write TLS cert generation script")))
        }
}

fn extract_sink_host(endpoint: &str) -> Option<String> {
        let endpoint = endpoint.trim();
        if endpoint.is_empty() {
                return None;
        }

        if let Some(without_scheme) = endpoint
                .strip_prefix("https://")
                .or_else(|| endpoint.strip_prefix("http://"))
        {
                let host_port = without_scheme.split('/').next()?;
                return Some(host_port.split(':').next().unwrap_or(host_port).to_string());
        }

        if endpoint.contains(':') {
                return Some(endpoint.split(':').next().unwrap_or(endpoint).to_string());
        }

        Some(endpoint.to_string())
}
