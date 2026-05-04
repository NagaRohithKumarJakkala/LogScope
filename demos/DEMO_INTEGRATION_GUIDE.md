# Demo Apps & Log Collection Integration Guide

This document shows you how to use the **otel-demo app** and **nginx-demo** with the log-collector system.

## Architecture

```
┌─────────────────────────────────┐      ┌─────────────────────────────────┐
│  otel-demo (Next.js)            │      │  nginx-demo                     │
│  - OTEL Logs Export             │      │  - Access/Error Logs            │
│  - Interactive UI               │      │  - Syslog Integration           │
│  - HTTP API (:4001)             │      │  - File Log Persistence         │
└──────────────┬──────────────────┘      └──────────────┬──────────────────┘
               │                                         │
               └───────────────────┬─────────────────────┘
                                   │
                    ┌──────────────▼────────────────┐
                    │  Log Collector (Edge Agent)   │
                    │  - Tails all log files        │
                    │  - OTEL log ingestion         │
                    │  - Syslog reception           │
                    │  - Transforms & PII masking   │
                    │  - TCP forwarding             │
                    └──────────────┬─────────────────┘
                                   │ TCP :9000
                    ┌──────────────▼────────────────┐
                    │  Central Ingestion Layer      │
                    │  - Vector Aggregator          │
                    │  - Data validation            │
                    │  - Kafka broker (Redpanda)    │
                    │  - Stream processing          │
                    └───────────────────────────────┘
```

## Quick Start (5 Minutes)

### 1. Start All Demo Apps

```bash
# From the project root
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  up -d
```

Check they're running:
```bash
docker ps | grep -E "otel-demo|nginx-demo"
```

### 2. Generate Some Logs

**OTEL Demo:**
```bash
# Via browser
open http://localhost:4001

# Or via curl
curl -X POST http://localhost:4001/api/logs \
  -H "Content-Type: application/json" \
  -d '{"level": "INFO", "message": "Test from CLI"}'
```

**Nginx Demo:**
```bash
# Generate access logs
curl http://localhost:8080

# Generate error logs
curl http://localhost:8080/error

# View logs
docker logs nginx-demo
```

### 3. Collect Logs with Wizard

```bash
cd log-collector
cargo run --bin log-collector wizard

# Follow prompts:
# Project: demo-logs
# Sources:
#   - Select "OTEL" (HTTP :4318)
#   - Select "Nginx" (/var/log/nginx/)
# Upstream: <your-backend-ip>:9000
# Service: demo-logs
```

### 4. Deploy Edge Agent with Apps

```bash
# Create .env with backend address
echo "UPSTREAM_ADDRESS=192.168.1.50:9000" > .env

# Start all services with edge agent
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  -f vector-pipeline/docker-compose.sidecar.yml \
  up -d
```

### 5. Verify Log Flow

```bash
# Check edge agent is running
docker logs vector-edge | tail -20

# Check it's forwarding logs
docker exec vector-edge cat /tmp/vector-buffer.pos | head -5
```

---

## Detailed Setup

### OTEL Demo App

**What it is:**
- Next.js application with OpenTelemetry integration
- Sends logs via HTTP to OTEL collector
- Interactive UI + API endpoint for testing

**Start:**
```bash
docker compose -f demos/otel-demo/docker-compose.yml up -d
```

**Use:**
- UI: http://localhost:4001
- API: `POST http://localhost:4001/api/logs`
- Health: `GET http://localhost:4001/api/health`

**Send logs:**
```bash
# Interactive UI
curl http://localhost:4001

# API endpoint
curl -X POST http://localhost:4001/api/logs \
  -H "Content-Type: application/json" \
  -d '{
    "level": "ERROR",
    "message": "Something went wrong",
    "timestamp": "2024-05-04T10:30:00Z"
  }'
```

**OTEL Endpoints (configured):**
- Traces: `http://localhost:4317/v1/traces`
- Logs: `http://localhost:4317/v1/logs`
- Metrics: `http://localhost:4317/v1/metrics`

### NGINX Demo

**What it is:**
- Lightweight nginx server
- Logs to `/var/log/nginx/` (persistent volume)
- Syslog integration for Docker log forwarding
- Two test endpoints (200 and 500)

**Start:**
```bash
docker compose -f demos/ngnix-demo/docker-compose.yml up -d
```

**Use:**
- Main: http://localhost:8080
- Error (for testing): http://localhost:8080/error

**Generate test logs:**
```bash
# Access logs
for i in {1..10}; do curl http://localhost:8080; done

# Error logs
curl http://localhost:8080/error

# View in container
docker exec nginx-demo tail -f /var/log/nginx/access.log
```

**Log paths (inside container):**
- Access: `/var/log/nginx/access.log`
- Error: `/var/log/nginx/error.log`

---

## Log Collection with Wizard

The **log-collector wizard** creates configurations for collecting logs from multiple sources.

### Run Wizard

```bash
cd log-collector
cargo run --bin log-collector wizard
```

### Example Session

```
g17 Wizard

Project name [my-project]: demo-logs
Create and use directory './demo-logs'? [Y/n]: y

========== ADD SOURCES ==========
Available sources (1-12, 0=done):
[2] Nginx ← Select this
[1] OTEL ← Then select this

Nginx access log [/var/log/nginx/access.log]: (press enter)
Nginx error log [/var/log/nginx/error.log]: (press enter)
Add more nginx sources? [y/N]: n

OTEL gRPC port [4317]: (press enter)
OTEL HTTP port [4318]: (press enter)
Add more OTEL sources? [y/N]: n

========== CONFIGURE SINK ==========
Upstream server address (IP:PORT): 192.168.1.50:9000
Service name [demo-logs]: (press enter)

========== REVIEW ==========
Configuration saved to: ./demo-logs/g17.yaml
```

### Generated Config

```yaml
project: demo-logs
service: demo-logs

sources:
  - kind: nginx
    access_log: /var/log/nginx/access.log
    error_log: /var/log/nginx/error.log

  - kind: otel
    grpc_port: 4317
    http_port: 4318

sinks:
  - kind: tcp
    address: 192.168.1.50:9000
    service_name: demo-logs
```

### Use Generated Config

```bash
# Start edge agent with this config
docker run \
  -v $(pwd)/demo-logs:/config:ro \
  -e UPSTREAM_ADDRESS=192.168.1.50:9000 \
  -e CONFIG_PATH=/config/g17.yaml \
  -p 4317:4317 \
  -p 4318:4318 \
  vector-edge:latest
```

---

## Combining Everything

### Full Stack with Log Collection

```bash
# 1. Run wizard and generate config
cd log-collector && cargo run --bin log-collector wizard

# 2. Set environment
export UPSTREAM_ADDRESS=192.168.1.50:9000
export CONFIG_DIR=./demo-logs

# 3. Start everything
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  -f vector-pipeline/docker-compose.sidecar.yml \
  -f ${CONFIG_DIR}/g17.yaml \
  --env-file .env \
  up -d

# 4. Verify
docker ps | grep -E "otel-demo|nginx-demo|vector-edge"

# 5. Generate test data
curl http://localhost:4001  # OTEL demo
curl http://localhost:8080  # Nginx
curl -X POST http://localhost:4001/api/logs \
  -d '{"level":"INFO","message":"Test"}'

# 6. Check agent forwarding
docker logs vector-edge | grep -i "delivered\|forwarded"
```

---

## Troubleshooting

### Apps not starting

```bash
# Check docker
docker ps -a

# Check logs
docker logs otel-demo-app
docker logs nginx-demo

# Rebuild
docker compose build --no-cache
```

### Logs not being collected

```bash
# 1. Verify edge agent is running
docker ps | grep vector-edge

# 2. Check agent logs
docker logs vector-edge | tail -50

# 3. Verify file paths exist
docker exec nginx-demo ls -la /var/log/nginx/

# 4. Test OTEL endpoint
curl http://localhost:4318/v1/logs

# 5. Check upstream connectivity
docker exec vector-edge nc -zv 192.168.1.50 9000
```

### Syslog not working

```bash
# Ensure SYSLOG_ADDRESS env var is set
echo $SYSLOG_ADDRESS

# Check syslog server is running on that port
netstat -tuln | grep 15140

# Restart with syslog address
export SYSLOG_ADDRESS=tcp://127.0.0.1:15140
docker compose up -d
```

### OTEL logs not exporting

```bash
# Check OTEL environment variables
docker exec otel-demo-app env | grep OTEL

# Test OTEL endpoint directly
curl -X POST http://localhost:4318/v1/logs \
  -H "Content-Type: application/json" \
  -d '{"resourceLogs":[]}'
```

---

## API Reference

### OTEL Demo App

#### POST /api/logs

Send a log entry.

```bash
curl -X POST http://localhost:4001/api/logs \
  -H "Content-Type: application/json" \
  -d '{
    "level": "INFO|DEBUG|WARN|ERROR",
    "message": "Your log message",
    "timestamp": "2024-05-04T10:30:00Z"
  }'
```

Response:
```json
{
  "ok": true,
  "timestamp": "2024-05-04T10:30:00Z",
  "level": "INFO",
  "message": "Your log message"
}
```

#### GET /api/health

Health check.

```bash
curl http://localhost:4001/api/health
```

Response:
```json
{
  "status": "ok",
  "service": "otel-demo-app",
  "version": "0.1.0"
}
```

### Nginx Demo

#### GET /

Health check endpoint.

```bash
curl http://localhost:8080
# Returns: "Hello from NGINX"
```

#### GET /error

Test error logging.

```bash
curl http://localhost:8080/error
# Returns 500 error
```

---

## Schema & Log Formats

### OTEL Logs (Exported)

```json
{
  "resourceLogs": [{
    "resource": {
      "attributes": [
        { "key": "service.name", "value": { "stringValue": "otel-demo-app" } }
      ]
    },
    "scopeLogs": [{
      "records": [{
        "timeUnixNano": "1714823400000000000",
        "severityNumber": 17,
        "severityText": "INFO",
        "body": { "stringValue": "Your log message" }
      }]
    }]
  }]
}
```

### Nginx Access Logs

```
192.168.1.100 - - [04/May/2024:10:30:45 +0000] "GET / HTTP/1.1" 200 17 "-" "curl/7.64.1"
```

### After Edge Agent Processing

```json
{
  "timestamp": "2024-05-04T10:30:45Z",
  "service": "demo-logs",
  "level": "INFO",
  "message": "GET / HTTP/1.1 - 200",
  "source": "nginx",
  "attributes": {
    "http_method": "GET",
    "http_path": "/",
    "http_status": "200"
  }
}
```

---

## Next Steps

1. **Deploy to production**: See [INTEGRATION_GUIDE.md](../INTEGRATION_GUIDE.md)
2. **Configure ML pipeline**: Set up stream processing for enrichment
3. **Monitor**: Use frontend dashboard at `http://<backend>:3000`
4. **Scale**: Adjust resource limits for high-volume logs

---

## Resources

- [OTEL Demo README](./otel-demo/README.md)
- [Nginx Demo README](./ngnix-demo/README.md)
- [Nginx Log Collection Guide](./ngnix-demo/NGINX_LOG_COLLECTION.md)
- [Main Integration Guide](../INTEGRATION_GUIDE.md)
- [Architecture Overview](../README.md)
- [Log Collector Wiki](../log-collector/README.md)
