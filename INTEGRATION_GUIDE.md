# Edge Agent Integration Guide

> **Audience:** Classmates who want to ship logs from their application to our central backend.

---

## What Is the Edge Agent?

The edge agent is a lightweight **sidecar container** that runs alongside your application. It collects every log your app emits, processes them locally (filters junk, normalizes the schema, and masks PII like emails, credit cards, and Aadhaar numbers), then forwards the cleaned data over a TCP connection to our central ingestion backend. You never need to think about the TCP protocol, buffering, retries, or data privacy — the agent handles all of it.

```
┌──────────────────────────────────────────────────────────┐
│  Your Application Container / Compose Stack              │
│                                                          │
│  [Your App] ──JSON over TCP :9001──► [Edge Agent]        │
│         or── write to /app/logs/ ──►      │              │
│         or── OTLP gRPC :4317 ────►        ▼              │
│                                       Filter (T0)        │
│                                       Normalize (T1)     │
│                                       PII Mask (T2)      │
│                                       Disk Buffer        │
│                                           │              │
└───────────────────────────────────────────┼──────────────┘
                                            │ TCP :9000
                                            ▼
                                  ┌─────────────────────┐
                                  │  Central Backend     │
                                  │  (Ingestion Layer)   │
                                  └─────────────────────┘
```

**Key things the agent does for you:**

| Concern | Handled by Agent |
|---------|-----------------|
| Transport/retries | TCP sink with disk-backed buffer; survives backend outages |
| Schema normalization | All logs are reformatted into a unified schema before leaving your container |
| PII masking | Emails, phone numbers, credit card numbers, Aadhaar, PAN, JWTs, and more are automatically redacted |
| Filtering | DEBUG-level and empty logs are dropped, saving bandwidth |

---

## Prerequisites

- **Docker** and **Docker Compose** installed on your machine.
- The edge agent code cloned (the `vector-pipeline/` directory from this repo).
- Network access to the central backend server (ask us for the IP/hostname and port).

---

## Quick Start (Fastest Path)

We provide a ready-made sidecar compose file. Three commands:

```bash
# 1. Clone (if you haven't already)
git clone <this-repo> && cd <this-repo>

# 2. Create a .env file with the backend address we give you
echo "UPSTREAM_ADDRESS=<BACKEND_IP>:9000" > .env

# 3. Start the agent alongside your app
docker compose -f docker-compose.yml -f vector-pipeline/docker-compose.sidecar.yml up -d
```

The agent is now running. Send a test log:

```bash
echo '{"level":"INFO","message":"hello from my app","service":"test"}' | nc localhost 9001
```

Check it arrived:

```bash
docker logs -f vector-edge
```

---

## Step 1 — Add the Edge Agent to Your Stack

### Option A: Use the sidecar compose file (recommended)

We ship `vector-pipeline/docker-compose.sidecar.yml`. Merge it with yours:

```bash
docker compose \
  -f docker-compose.yml \
  -f vector-pipeline/docker-compose.sidecar.yml \
  up -d
```

Create a `.env` file (or set these in your shell):

```dotenv
# REQUIRED — the backend address we give you
UPSTREAM_ADDRESS=192.168.1.50:9000

# OPTIONAL — override if vector-pipeline/ is elsewhere
VECTOR_PIPELINE_DIR=./vector-pipeline

# OPTIONAL — directory where your app writes .log files
APP_LOG_DIR=./logs
```

### Option B: Paste the service into your own compose file

```yaml
services:
  # ... your existing app service ...

  vector-edge:
    image: timberio/vector:latest-alpine
    container_name: vector-edge
    environment:
      - UPSTREAM_ADDRESS=${UPSTREAM_ADDRESS:?Set UPSTREAM_ADDRESS in .env}
      - VECTOR_LOG=info
    volumes:
      - ./vector-pipeline/vector.toml:/etc/vector/vector.toml:ro
      - ./vector-pipeline/configs.d:/etc/vector/configs.d:ro
      - ./vector-pipeline/buffers:/var/lib/vector/buffer
      - ./logs:/app/logs:ro          # your app's log directory
    ports:
      - "4317:4317"   # OTLP gRPC
      - "4318:4318"   # OTLP HTTP
      - "9001:9001"   # Raw TCP/JSON — easiest option
      - "8686:8686"   # Agent health API
    command:
      - "--config"
      - "/etc/vector/vector.toml"
      - "--config"
      - "/etc/vector/configs.d/*.toml"
      - "--watch-config"
    deploy:
      resources:
        limits:
          cpus: "2.0"
          memory: 512M
    restart: unless-stopped
```

> **Tip:** Your app and the edge agent share the same Docker network automatically. Your app can reach the agent at hostname `vector-edge`.

### Option C: Run the agent outside Docker

If you have Vector installed locally:

```bash
UPSTREAM_ADDRESS=192.168.1.50:9000 ./vector-pipeline/start-agent.sh
```

---

## Step 2 — Configure the Backend Address

The `vector.toml` sink is already templatized:

```toml
[sinks.upstream]
address = "${UPSTREAM_ADDRESS:-dummy-lb:9000}"
```

Set `UPSTREAM_ADDRESS` via your `.env` file, shell, or compose `environment:` block. No file edits needed.

---

## Step 3 — Send Logs from Your Application

Pick whichever method matches your stack. They are listed from **easiest** to **most featured**.

### Option A: Raw TCP/JSON on port 9001 (easiest — any language)

Send a single JSON line terminated by `\n` to port **9001**. No SDK, no library — any language with a TCP socket works. The agent parses JSON fields like `level`, `message`, and `service` automatically.

#### Python

```python
import socket, json

log = json.dumps({
    "level": "ERROR",
    "message": "Disk usage at 95%",
    "service": "monitoring-agent",
}) + "\n"

with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
    s.connect(("vector-edge", 9001))   # or ("localhost", 9001) from the host
    s.sendall(log.encode())
```

#### Java

```java
import java.io.*;
import java.net.*;

try (Socket s = new Socket("vector-edge", 9001);
     PrintWriter w = new PrintWriter(s.getOutputStream(), true)) {
    w.println("{\"level\":\"ERROR\",\"message\":\"Connection pool exhausted\",\"service\":\"order-svc\"}");
}
```

#### Node.js

```javascript
const net = require("net");
const client = net.createConnection({ host: "vector-edge", port: 9001 }, () => {
  client.end(JSON.stringify({
    level: "WARN",
    message: "Cache miss rate above threshold",
    service: "cache-svc",
  }) + "\n");
});
```

#### Go

```go
conn, _ := net.Dial("tcp", "vector-edge:9001")
fmt.Fprintln(conn, `{"level":"INFO","message":"Server started","service":"api-gw"}`)
conn.Close()
```

#### Bash (netcat)

```bash
echo '{"level":"INFO","message":"Deployment complete","service":"deploy-bot"}' | nc vector-edge 9001
```

#### cURL (from host machine, for quick testing)

```bash
echo '{"level":"INFO","message":"test log"}' | nc localhost 9001
```

---

### Option B: Write to a log file (zero-code integration)

Mount a shared volume at `/app/logs` inside the agent container (already done in the sidecar compose file). Any `.log` or `.json` file your app writes there is automatically tailed.

```yaml
# In your app's compose service:
services:
  my-app:
    volumes:
      - ./logs:/app/logs   # same volume the agent reads
```

Then in your app, just write to a file:

```python
# Python example
import json, pathlib

log_file = pathlib.Path("/app/logs/my-app.log")
log_file.parent.mkdir(parents=True, exist_ok=True)

with open(log_file, "a") as f:
    f.write(json.dumps({"level": "INFO", "message": "User signed up", "service": "auth"}) + "\n")
```

```bash
# Bash — append a line
echo '{"level":"WARN","message":"Slow query detected","service":"db-svc"}' >> /app/logs/app.log
```

> **Note:** For structured field extraction (severity, service name), write JSON lines. Plain text lines will still be ingested but fields default to `INFO` / `unknown`.

---

### Option C: OTLP gRPC/HTTP (recommended for OpenTelemetry-instrumented apps)

If your app already uses an OpenTelemetry SDK, point the exporter at the agent:

| Protocol | Endpoint |
|----------|----------|
| gRPC | `vector-edge:4317` |
| HTTP | `vector-edge:4318` |

#### Python

```bash
pip install opentelemetry-sdk opentelemetry-exporter-otlp
```

```python
from opentelemetry.sdk._logs import LoggerProvider
from opentelemetry.sdk._logs.export import BatchLogRecordProcessor
from opentelemetry.exporter.otlp.proto.grpc._log_exporter import OTLPLogExporter
from opentelemetry._logs import set_logger_provider
import logging

exporter = OTLPLogExporter(endpoint="http://vector-edge:4317", insecure=True)
provider = LoggerProvider()
provider.add_log_record_processor(BatchLogRecordProcessor(exporter))
set_logger_provider(provider)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("my-app")
logger.info("Order placed", extra={"order_id": "12345"})
```

#### Java (Spring Boot)

Add the OTel Java agent to your Dockerfile:

```dockerfile
ADD https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/latest/download/opentelemetry-javaagent.jar /opt/otel-agent.jar

ENV OTEL_EXPORTER_OTLP_ENDPOINT=http://vector-edge:4317
ENV OTEL_EXPORTER_OTLP_PROTOCOL=grpc
ENV OTEL_SERVICE_NAME=my-java-app

ENTRYPOINT ["java", "-javaagent:/opt/otel-agent.jar", "-jar", "app.jar"]
```

Then just use SLF4J/Logback — the agent auto-instruments it:

```java
Logger log = LoggerFactory.getLogger("my-app");
log.info("Order placed successfully");
```

#### cURL (quick test via OTLP HTTP)

```bash
curl -X POST http://localhost:4318/v1/logs \
  -H "Content-Type: application/json" \
  -d '{
    "resourceLogs": [{
      "resource": {"attributes": [{"key":"service.name","value":{"stringValue":"test-svc"}}]},
      "scopeLogs": [{"logRecords": [{
        "timeUnixNano": "1700000000000000000",
        "severityText": "ERROR",
        "body": {"stringValue": "Something broke!"}
      }]}]
    }]
  }'
```

---

### Option D: Syslog (for legacy services)

Point your syslog output at `vector-edge:5140` (TCP):

```bash
logger --tcp --server vector-edge --port 5140 "Application started OK"
```

---

## Step 4 — Verify It Works

### Check agent health

```bash
curl http://localhost:8686/health
# Expected: {"ok":true}
```

### Watch processed logs in real-time

```bash
docker logs -f vector-edge
```

You should see JSON lines flowing through the console debug sink, with PII fields showing as `[REDACTED_*]`.

### Confirm the backend received data

Ask us to check the backend logs, or if you have access:

```bash
docker logs -f <backend-container-name>
```

---

## Supported Input Ports (Summary)

| Port | Protocol | Structured? | Use Case |
|------|----------|-------------|----------|
| `9001` | Raw TCP/JSON | Yes (send JSON lines) | **Easiest.** Any language with a TCP socket. |
| — | File tail | Yes (write JSON lines) | **Zero-code.** App writes to `/app/logs/*.log`. |
| `4317` | OTLP gRPC | Full | OpenTelemetry-instrumented apps |
| `4318` | OTLP HTTP | Full | Same, over HTTP/JSON |
| `5140` | Syslog (TCP) | Partial | Legacy syslog emitters |
| `8686` | HTTP | — | Agent health/metrics API (not for log ingestion) |

---

## Files You Get

| File | Purpose |
|------|---------|
| `vector-pipeline/docker-compose.sidecar.yml` | Drop-in sidecar compose — merge with yours |
| `vector-pipeline/start-agent.sh` | Shell wrapper for running the agent outside Docker |
| `vector-pipeline/vector.toml` | Main pipeline config (sources, transforms, sink) |
| `vector-pipeline/configs.d/legacy.toml` | Optional HTTP-polling source for legacy APIs |

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `connection refused` on 4317 or 9001 | Make sure `vector-edge` is running: `docker ps` |
| Logs appear but backend never receives them | Check `UPSTREAM_ADDRESS` in `.env` — is the IP/port correct and reachable? |
| Agent OOMs or restarts | Lower `max_size` in `[sinks.upstream.buffer]` or increase the container memory limit |
| `Input "legacy_http" doesn't match` error | Mount `configs.d/` — see the volumes in Step 1 |
| Fields show `severity_text: INFO` and `service_name: unknown` | You're sending plain text instead of JSON. Send JSON lines with `level` and `service` keys. |

---

## FAQ

**Q: Does the agent modify my application code?**
No. It runs as a separate container. Your app just sends logs to it over the network (localhost or Docker hostname) or writes to a shared log file.

**Q: What happens if the backend is down?**
The agent buffers data to disk (up to ~286 MB by default). When the backend comes back, buffered data is automatically forwarded. If the buffer fills up, new logs block until space is available (no data loss).

**Q: Is my data safe? What about PII?**
All PII (emails, phone numbers, Aadhaar, PAN, credit cards, JWTs, passwords, etc.) is masked **before** data leaves your container. The backend never sees raw PII.

**Q: Can I change the log level filter?**
By default, `DEBUG` level logs are dropped to save bandwidth. To change this, edit the `t0_filter_otel` and `t0_filter_legacy` transforms in `vector.toml`.

**Q: What JSON fields should I include in my log lines?**
At minimum: `message` (the log text). For best results, also include `level` (e.g. `INFO`, `ERROR`) and `service` (your app name). All other fields are auto-filled with safe defaults.
