# ✅ OTEL Demo App & Nginx Log Collection - Setup Complete

## What Was Created

### 1. **otel-demo App** (NEW)
A production-ready Next.js application with OpenTelemetry integration.

**Location:** `demos/otel-demo/`

**Features:**
- ✅ Next.js 14 with TypeScript
- ✅ OTEL HTTP log exporter (ports 4317/4318)
- ✅ Interactive UI for sending logs
- ✅ REST API (`POST /api/logs`, `GET /api/health`)
- ✅ Docker support with hot-reload in dev mode
- ✅ Syslog integration for log forwarding

**Quick Start:**
```bash
cd demos/otel-demo
npm install
npm run dev
# Open http://localhost:4001
```

**Or with Docker:**
```bash
docker compose -f demos/otel-demo/docker-compose.yml up -d
```

---

### 2. **Enhanced Nginx Demo** (UPDATED)
Updated nginx-demo with full logging and collection support.

**Location:** `demos/ngnix-demo/`

**Improvements:**
- ✅ Syslog integration for log forwarding
- ✅ Persistent log volume at `/var/log/nginx/`
- ✅ Docker logging driver configured
- ✅ New README with setup instructions
- ✅ New detailed collection guide

**Key Files:**
- `docker-compose.yml` - Updated with logging config
- `README.md` - Complete usage guide
- `NGINX_LOG_COLLECTION.md` - Detailed wizard instructions

---

### 3. **Integration Guides** (NEW)
Complete documentation for the log collection pipeline.

**Files Created:**

| File | Location | Purpose |
|------|----------|---------|
| **DEMO_INTEGRATION_GUIDE.md** | `demos/` | Comprehensive integration guide with examples |
| **QUICK_REFERENCE.md** | `demos/` | 1-page quick reference card |
| **NGINX_LOG_COLLECTION.md** | `demos/ngnix-demo/` | Detailed wizard walkthrough |
| **README.md** | `demos/otel-demo/` | OTEL demo app guide |
| **README.md** | `demos/ngnix-demo/` | Nginx setup guide |

---

## Quick Start (Choose One)

### Option 1: Demo Apps Only (No Log Collection)

```bash
# Start both apps
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  up -d

# Access
open http://localhost:4001  # OTEL Demo
open http://localhost:8080  # Nginx Demo

# Generate logs
curl -X POST http://localhost:4001/api/logs \
  -H "Content-Type: application/json" \
  -d '{"level":"INFO","message":"Hello OTEL"}'

curl http://localhost:8080
curl http://localhost:8080/error
```

### Option 2: With Log Collection via Wizard

```bash
# 1. Run wizard to generate config
cd log-collector
cargo run --bin log-collector wizard

# When prompted, select:
# - Nginx source
# - OTEL source
# - Your upstream address (e.g., 192.168.1.50:9000)

# 2. Set environment
export UPSTREAM_ADDRESS=192.168.1.50:9000

# 3. Start with edge agent
docker compose \
  -f demos/otel-demo/docker-compose.yml \
  -f demos/ngnix-demo/docker-compose.yml \
  -f vector-pipeline/docker-compose.sidecar.yml \
  up -d

# 4. Verify
docker logs vector-edge | grep "delivered\|forwarded"
```

---

## How to Use

### OTEL Demo App

**Via Browser:**
1. Open http://localhost:4001
2. Select log level (INFO, DEBUG, WARN, ERROR)
3. Enter message
4. Click "Send Log"

**Via API:**
```bash
curl -X POST http://localhost:4001/api/logs \
  -H "Content-Type: application/json" \
  -d '{
    "level": "ERROR",
    "message": "Database connection failed",
    "timestamp": "2024-05-04T10:30:00Z"
  }'
```

**Response:**
```json
{
  "ok": true,
  "timestamp": "2024-05-04T10:30:00Z",
  "level": "ERROR",
  "message": "Database connection failed"
}
```

### Nginx Demo

**Generate Access Logs:**
```bash
curl http://localhost:8080
# Logs to: /var/log/nginx/access.log
```

**Generate Error Logs:**
```bash
curl http://localhost:8080/error
# Logs to: /var/log/nginx/error.log
```

**View Logs:**
```bash
docker exec nginx-demo tail -f /var/log/nginx/access.log
docker exec nginx-demo tail -f /var/log/nginx/error.log
```

### Log Collector Wizard

**Run:**
```bash
cd log-collector
cargo run --bin log-collector wizard
```

**Follow the prompts to:**
1. Name your project
2. Select log sources (OTEL, Nginx, etc.)
3. Configure your upstream backend address
4. Generate `g17.yaml` configuration

**See detailed guide:** `demos/ngnix-demo/NGINX_LOG_COLLECTION.md`

---

## Architecture

```
┌─────────────────────────────┐      ┌─────────────────────────────┐
│  otel-demo                  │      │  nginx-demo                 │
│  • Next.js app              │      │  • Nginx server             │
│  • OTEL HTTP exporter       │      │  • Log files                │
│  • Interactive UI           │      │  • Syslog integration       │
│  • :4001 & :4317/:4318      │      │  • :8080                    │
└────────────┬────────────────┘      └────────────┬────────────────┘
             │                                    │
             └──────────────┬─────────────────────┘
                            │
                 ┌──────────▼──────────┐
                 │  Log Collector      │
                 │  (Edge Agent)       │
                 │                     │
                 │ • Tail files        │
                 │ • OTEL ingestion    │
                 │ • Syslog listen     │
                 │ • Transform logs    │
                 │ • Buffer & forward  │
                 └──────────┬──────────┘
                            │ TCP :9000
                 ┌──────────▼──────────┐
                 │ Central Ingestion   │
                 │ (Your Backend)      │
                 │                     │
                 │ • Vector Agg        │
                 │ • Redpanda/Kafka    │
                 │ • ClickHouse        │
                 │ • ML Pipeline       │
                 └─────────────────────┘
```

---

## File Structure

```
demos/
├── otel-demo/                          ← NEW: OTEL Next.js app
│   ├── app/
│   │   ├── page.tsx                    (UI & API)
│   │   ├── layout.tsx
│   │   ├── globals.css
│   │   └── api/
│   │       ├── logs/route.ts           (POST /api/logs)
│   │       └── health/route.ts
│   ├── instrumentation.ts              (OTEL setup)
│   ├── docker-compose.yml
│   ├── Dockerfile
│   ├── package.json
│   ├── next.config.mjs
│   ├── tsconfig.json
│   ├── .env.local
│   ├── README.md
│   └── public/
│
├── ngnix-demo/                         ← UPDATED
│   ├── docker-compose.yml              (+ logging config)
│   ├── nginx.conf
│   ├── README.md                       (NEW)
│   └── NGINX_LOG_COLLECTION.md         (NEW)
│
├── DEMO_INTEGRATION_GUIDE.md           ← NEW
├── QUICK_REFERENCE.md                  ← NEW
│
└── [other existing demos...]
```

---

## Key Endpoints

| App | Endpoint | Method | Purpose |
|-----|----------|--------|---------|
| **OTEL Demo** | http://localhost:4001 | GET | UI |
| | /api/logs | POST | Send logs |
| | /api/health | GET | Health |
| **OTEL Collector** | http://localhost:4317 | gRPC | Traces/logs/metrics |
| | http://localhost:4318 | HTTP | Alternative |
| **Nginx** | http://localhost:8080 | GET | Main (200) |
| | /error | GET | Error test (500) |

---

## Environment Variables

### OTEL Demo (.env.local)
```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:4317/v1/traces
OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://localhost:4317/v1/logs
OTEL_SERVICE_NAME=otel-demo-app
```

### Nginx Demo (docker-compose.yml)
```bash
SYSLOG_ADDRESS=tcp://127.0.0.1:15140
```

---

## Troubleshooting

### Apps not starting?
```bash
docker compose -f demos/otel-demo/docker-compose.yml logs
docker compose -f demos/ngnix-demo/docker-compose.yml logs
```

### Logs not being collected?
```bash
# Check edge agent
docker logs vector-edge

# Check file paths
docker exec nginx-demo ls -la /var/log/nginx/

# Verify backend connectivity
docker exec vector-edge nc -zv 192.168.1.50 9000
```

### OTEL endpoint not responding?
```bash
curl http://localhost:4318
docker exec otel-demo-app env | grep OTEL
```

---

## Documentation

| Document | Location | Purpose |
|----------|----------|---------|
| **QUICK_REFERENCE.md** | `demos/` | One-page quick start |
| **DEMO_INTEGRATION_GUIDE.md** | `demos/` | Complete integration guide with examples |
| **NGINX_LOG_COLLECTION.md** | `demos/ngnix-demo/` | Detailed wizard walkthrough |
| **otel-demo/README.md** | `demos/otel-demo/` | OTEL app documentation |
| **ngnix-demo/README.md** | `demos/ngnix-demo/` | Nginx documentation |
| **INTEGRATION_GUIDE.md** | Root | Full system integration guide |

---

## Next Steps

1. **Start the apps** - Run Quick Start above
2. **Generate logs** - Use UIs or curl commands
3. **Set up collection** - Run the log-collector wizard
4. **Monitor** - View ingestion layer dashboard
5. **Scale** - Add more data sources or increase throughput

---

## Support

- **OTEL Demo Issues:** See `demos/otel-demo/README.md`
- **Nginx Setup:** See `demos/ngnix-demo/README.md`  
- **Log Collection:** See `demos/ngnix-demo/NGINX_LOG_COLLECTION.md`
- **Full Integration:** See `INTEGRATION_GUIDE.md`
- **Quick Reference:** See `demos/QUICK_REFERENCE.md`

---

**Created:** May 4, 2024
**Status:** ✅ Ready to use
