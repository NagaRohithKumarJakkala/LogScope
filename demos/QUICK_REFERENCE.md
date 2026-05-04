# Quick Reference: OTEL Demo + Nginx Log Collection

## File Structure

```
demos/
├── otel-demo/                          ← NEW: OTEL with Next.js
│   ├── app/
│   │   ├── layout.tsx                  (Layout)
│   │   ├── page.tsx                    (Interactive UI)
│   │   ├── globals.css                 (Styling)
│   │   └── api/
│   │       ├── logs/route.ts           (POST /api/logs - send logs)
│   │       └── health/route.ts         (GET /api/health)
│   ├── instrumentation.ts              (OTEL SDK setup)
│   ├── docker-compose.yml              (Dev environment)
│   ├── Dockerfile                      (Production build)
│   ├── package.json                    (Dependencies)
│   ├── next.config.mjs                 (Next.js config)
│   ├── tsconfig.json                   (TypeScript)
│   ├── .env.local                      (OTEL endpoints)
│   ├── .gitignore
│   ├── README.md                       (App guide)
│   └── public/                         (Static assets)
│
├── ngnix-demo/                         ← UPDATED: Log collection support
│   ├── docker-compose.yml              (Updated with syslog + logging)
│   ├── nginx.conf                      (Server config)
│   ├── README.md                       (NEW: Usage guide)
│   └── NGINX_LOG_COLLECTION.md         (NEW: Detailed wizard guide)
│
└── DEMO_INTEGRATION_GUIDE.md           ← NEW: Complete integration guide
```

## 1-Minute Start

```bash
# Terminal 1: Start apps
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  up -d

# Terminal 2: Use apps
open http://localhost:4001                    # OTEL Demo UI
open http://localhost:8080                    # Nginx Demo

# Terminal 3: Generate logs
curl -X POST http://localhost:4001/api/logs \
  -H "Content-Type: application/json" \
  -d '{"level":"INFO","message":"Hello OTEL"}'

curl http://localhost:8080
curl http://localhost:8080/error
```

## 5-Minute Setup with Log Collection

```bash
# 1. Generate config via wizard
cd log-collector
cargo run --bin log-collector wizard
# → Creates: ./my-project/g17.yaml

# 2. Set backend address
export UPSTREAM_ADDRESS=192.168.1.50:9000

# 3. Start all with edge agent
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  -f vector-pipeline/docker-compose.sidecar.yml \
  up -d

# 4. Verify
docker ps | grep -E "otel-demo|nginx-demo|vector-edge"
docker logs vector-edge | head -20
```

## Key Endpoints

| Service | Endpoint | Method | Purpose |
|---------|----------|--------|---------|
| **OTEL Demo** | http://localhost:4001 | GET | Interactive UI |
| | /api/logs | POST | Send logs |
| | /api/health | GET | Health check |
| **Nginx** | http://localhost:8080 | GET | Main endpoint (200) |
| | /error | GET | Error endpoint (500) |
| **OTEL Collector** | http://localhost:4317 | gRPC | Traces/Logs/Metrics |
| | http://localhost:4318 | HTTP | Alternative protocol |

## Sending Logs - Examples

### OTEL Demo UI
```
1. Visit http://localhost:4001
2. Select log level: INFO/DEBUG/WARN/ERROR
3. Enter message: "My test message"
4. Click: 📤 Send Log
```

### OTEL Demo API
```bash
# Basic
curl -X POST http://localhost:4001/api/logs \
  -H "Content-Type: application/json" \
  -d '{"level":"INFO","message":"Test"}'

# With timestamp
curl -X POST http://localhost:4001/api/logs \
  -H "Content-Type: application/json" \
  -d '{
    "level":"ERROR",
    "message":"Database connection failed",
    "timestamp":"2024-05-04T10:30:00Z"
  }'
```

### Nginx
```bash
# Generate access logs
curl http://localhost:8080
curl http://localhost:8080/status

# Generate error logs  
curl http://localhost:8080/error

# View logs in container
docker exec nginx-demo tail -f /var/log/nginx/access.log
docker exec nginx-demo tail -f /var/log/nginx/error.log
```

## Log Collection Wizard - Quick Flow

```bash
cargo run --bin log-collector wizard

# Prompts:
Project name?                          → demo-logs
Create directory?                      → yes
Select sources (1-12, 0 done)?         → 2 (Nginx)
Access log path?                       → [press enter]
Error log path?                        → [press enter]
More nginx sources?                    → n
Select sources (1-12, 0 done)?         → 1 (OTEL)
OTEL gRPC port?                        → [press enter]
OTEL HTTP port?                        → [press enter]
More OTEL sources?                     → n
Select sources (1-12, 0 done)?         → 0 (done)
Upstream server address?               → 192.168.1.50:9000
Service name?                          → [press enter]

# Result: demo-logs/g17.yaml created ✓
```

## Troubleshooting Checklist

```bash
# Are apps running?
docker ps | grep -E "otel-demo|nginx-demo"

# Check app logs
docker logs otel-demo-app
docker logs nginx-demo

# Is edge agent running?
docker ps | grep vector-edge
docker logs vector-edge | tail -20

# Can agent reach backend?
docker exec vector-edge nc -zv 192.168.1.50 9000

# Do log files exist?
docker exec nginx-demo ls -la /var/log/nginx/

# Is OTEL endpoint responding?
curl http://localhost:4318

# Check env vars
docker exec otel-demo-app env | grep OTEL
```

## Important Paths

| Inside Container | Outside Container | Purpose |
|------------------|-------------------|---------|
| `/var/log/nginx/access.log` | (persistent volume) | Nginx access logs |
| `/var/log/nginx/error.log` | (persistent volume) | Nginx error logs |
| `/app` | `./demos/otel-demo/` | OTEL app source |
| `/config/g17.yaml` | `./demo-logs/g17.yaml` | Collection config |

## Environment Variables

### OTEL Demo
```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:4317/v1/traces
OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://localhost:4317/v1/logs
OTEL_SERVICE_NAME=otel-demo-app
```

### Nginx Demo
```bash
SYSLOG_ADDRESS=tcp://127.0.0.1:15140
```

### Edge Agent
```bash
UPSTREAM_ADDRESS=192.168.1.50:9000
CONFIG_PATH=/config/g17.yaml
VECTOR_PIPELINE_DIR=./vector-pipeline
```

## Docker Compose Commands

```bash
# Start all
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  up -d

# Stop all
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  down

# View logs
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  logs -f

# Restart
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  restart
```

## Next Steps After Setup

1. **Generate test data** - Use the UIs to create logs
2. **Deploy edge agent** - Run the wizard and docker compose with sidecar
3. **Monitor backend** - Check ingestion layer is receiving logs
4. **Scale** - Add more demo apps or data sources
5. **Production** - Refer to [INTEGRATION_GUIDE.md](../INTEGRATION_GUIDE.md)

---

**For detailed info:**
- OTEL Demo: [demos/otel-demo/README.md](./otel-demo/README.md)
- Nginx: [demos/ngnix-demo/README.md](./ngnix-demo/README.md)
- Nginx Collection: [demos/ngnix-demo/NGINX_LOG_COLLECTION.md](./ngnix-demo/NGINX_LOG_COLLECTION.md)
- Full Guide: [DEMO_INTEGRATION_GUIDE.md](./DEMO_INTEGRATION_GUIDE.md)
