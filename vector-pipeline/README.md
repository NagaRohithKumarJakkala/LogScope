# Sprint 1  Data Acquiring Layer (Telemetry Pipeline)

## Team: G17

| Member | Role | Components |
|--------|------|------------|
| Pakki Sai Kaushik | Core Ingestion & Upstream Sink | `SRC_GRPC`, `SINK_UPSTREAM`, mTLS |
| Muvvala Sairam Suhas | Legacy Integration & Dynamic Config | `SRC_HTTP`, Legacy APIs, Hot-Reload |
| Kasturi Sai Rishi, Gopi Charan | Categorization & Normalization | `T0`, `T1`, DEV_NULL, Schema |
| Krapa Sandeep | Security & PII Masking | `T2`, Regex, Pre-buffer Sanitization |
| Jakkala Naga Rohith Kumar | Resilience & Resource Limits | `BUF_MEM`, `BUF_DISK`, Resource Limits |

---

## Architecture

```
[OTel App] ──gRPC:4317──> [Vector Agent] ──mTLS──> [Dummy Load Balancer]
                              │
[Legacy API] ──HTTP Poll──────┘
                              │
              ┌───────────────┼───────────────┐
              │    T0 (Filter/Categorize)     │
              │    T1 (Normalize Schema)      │
              │    T2 (PII Masking)           │
              │    Buffer (Memory)            │
              └───────────────┼───────────────┘
                              │
                         Upstream Sink
```

---

## Project Structure

```
vector-pipeline/
├── vector.toml              # Main Vector pipeline configuration
├── configs.d/
│   └── legacy.toml          # Dynamic config for legacy HTTP polling
├── docker-compose.yml       # Full deployment orchestration
├── dummy-lb/
│   ├── Dockerfile
│   └── server.py            # mTLS-capable upstream receiver
├── legacy-server/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── server.py            # Mock legacy JSON API
├── certs/                   # Generated mTLS certificates (not committed)
├── buffers/                 # Internal buffer directory
├── generate-certs.sh        # Certificate generation script
├── chaos_test.sh            # Chaos engineering test script
├── setup-ubuntu.sh          # Ubuntu 24.04 environment setup
└── README.md
```

**Deployment Target:** Ubuntu 24.04 LTS

---

## Quick Start (Ubuntu 24.04)

### 0. Set Up Ubuntu Environment (First Time Only)

```bash
chmod +x setup-ubuntu.sh
sudo bash setup-ubuntu.sh
# Log out and back in for Docker group permissions
```

This installs Docker Engine, Docker Compose, OpenSSL, and Git on Ubuntu 24.04.

### 1. Generate mTLS Certificates

```bash
chmod +x generate-certs.sh
./generate-certs.sh
```

This creates CA, server, and client certificates in the `certs/` directory.

### 2. Start the Pipeline

```bash
docker compose up -d
```

> Port note: the legacy mock server host port is configurable via
> `LEGACY_SERVER_HOST_PORT` and defaults to `8084` in this standalone stack.

This starts:
- **Vector Agent**  telemetry pipeline processor (port 4317)
- **Dummy Load Balancer**  upstream sink target (port 9000)
- **Legacy Server**  mock legacy JSON API (host port 8084 → container port 8084)

### 3. (Optional) Run OTel Demo Traffic

```bash
docker compose --profile demo up -d otel-demo
```

### 4. Check Logs

```bash
# Vector agent logs (shows processed telemetry)
docker logs -f vector-agent

# Dummy LB logs (shows received upstream data)
docker logs -f dummy-lb

# Legacy server logs
docker logs -f legacy-server
```

---

## Testing

### Basic Ingestion Test
Send OTLP data via gRPC:
```bash
docker compose --profile demo up otel-demo
```
Verify data appears in `docker logs vector-agent`.

### mTLS Validation
1. With valid certs: connection succeeds
2. Remove client cert and restart Vector: connection must fail
3. Use wrong CA: TLS handshake must fail

### Trace Context Preservation
Check that `trace_id` and `span_id` in Vector console output match the original OTel app values.

### PII Masking Verification
Send logs containing emails, credit cards, SSNs  verify they appear as `[REDACTED_*]` in output.

### Hot Reload Test
```bash
# Add a new config file while pipeline is running
cp configs.d/legacy.toml configs.d/legacy2.toml
# Edit the new file with different endpoint/settings
# Vector should reload automatically - check logs for reload confirmation
```

### Chaos Test (Fault Tolerance)
```bash
chmod +x chaos_test.sh
./chaos_test.sh
```

---

## Vector Unit Tests

Run the built-in VRL unit tests:
```bash
docker exec vector-agent vector test /etc/vector/vector.toml
```

---

## Configuration Details

### Sources
| Source | Type | Details |
|--------|------|---------|
| `otlp_grpc` | OpenTelemetry gRPC/HTTP | Ports 4317 (gRPC) / 4318 (HTTP), accepts OTLP logs/traces |
| `legacy_http` | HTTP Client | Polls legacy API every 5 seconds |
| `legacy_file` | File | Reads standard and legacy logs from `/var/log/*` |
| `legacy_syslog` | Syslog | Port 5140 (TCP), accepts syslog data |
| `legacy_tcp_socket` | Socket | Port 9001 (TCP), accepts raw bytes |

### Transforms
| Transform | Stage | Purpose |
|-----------|-------|---------|
| `t0_filter` | T0 | Drop DEBUG, empty body, missing timestamp |
| `t1_normalize` | T1 | Unified schema mapping |
| `t2_masking` | T2 | PII redaction (email, CC, SSN) |

### Sinks
| Sink | Type | Target |
|------|------|--------|
| `upstream` | Socket (TCP)| dummy-lb:9000 |
| `console_debug` | Console | stdout (JSON) |

### Buffer
- **Memory**: Fast path with 10 events max or `0.05s` flush threshold. `when_full = block` policy.

### Resource Limits (Docker)
- CPU: 2 cores max
- Memory: 512MB max

---

## Risk Mitigation

| Risk | Strategy |
|------|----------|
| gRPC bind failure | Address set to `0.0.0.0`, port 4317 exposed |
| TLS handshake failures | Full CA chain validated, SAN configured for `dummy-lb` |
| Trace context loss | No transform modifies `trace_id`/`span_id` |
| PII leakage | Regex + structured field masking before buffer |
| Regex backtracking | `contains()` pre-checks gate expensive regex |
| Data loss on network failure | Memory buffer with `when_full = block` policy |
| OOM crashes | Docker resource limits enforced |
