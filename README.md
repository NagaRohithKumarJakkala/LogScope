# IDOP — Intelligence-Driven Observability Platform (Collection Layer)

**Team G17** — Software Engineering Final Project

> End-to-end telemetry collection system: from edge agents ingesting OTel and legacy sources, through a stateless aggregation tier, into durable Kafka-backed storage with real-time stream processing — all observable through a full-stack Next.js frontend.

---

## Architecture

```
                          ┌──────────────────────────────────────────────────────┐
                          │              INGESTION LAYER                         │
                          │                                                      │
 ┌───────────────────┐    │  ┌─────────┐    ┌─────────────────┐    ┌──────────┐ │
 │  EDGE AGENT       │    │  │ Envoy   │    │ Vector          │    │ Redpanda │ │
 │                   │    │  │ L4/L7   │───→│ Aggregator      │───→│ (Kafka)  │ │
 │ • OTLP gRPC/HTTP  │───→│  │ LB      │    │                 │    │          │ │
 │ • Legacy HTTP Poll│    │  │ :10000  │    │ • Validation    │    │ • hot    │ │
 │ • Legacy Syslog   │    │  └─────────┘    │ • ML Features   │    │ • cold   │ │
 │ • Legacy TCP      │    │                 │ • Tail Sampling │    │ • dlq    │ │
 │                   │    │                 │ • Routing       │    │ • ml-feat│ │
 │ T0: Filter        │    │                 └─────────────────┘    │ • alerts │ │
 │ T1: Normalize     │    │                                        └────┬─────┘ │
 │ T2: PII Mask      │    │                          ┌──────────────────┤       │
 │ Buffer → TCP:9000 │    │                     ┌────▼──────┐    ┌─────▼─────┐ │
 └───────────────────┘    │                     │ ClickHouse │    │   Flink   │ │
                          │                     │ Cold Path  │    │  Hot Path │ │
                          │                     │ MergeTree  │    │ Windowed  │ │
                          │                     └────────────┘    └───────────┘ │
                          └──────────────────────────────────────────────────────┘
                                       │
                          ┌────────────┴────────────────────────────────────────┐
                          │              FRONTEND LAYER                         │
                          │  ┌──────────────────────┐  ┌────────────────────┐  │
                          │  │  Prototype_Frontend   │  │  Portal (nginx)    │  │
                          │  │  Next.js 16 :4000     │  │  Static SPA :7000  │  │
                          │  │  Multi-tenant UI      │  │  Grafana embeds    │  │
                          │  └──────────────────────┘  └────────────────────┘  │
                          └─────────────────────────────────────────────────────┘
```

## Team

| Member | Role | Components |
|--------|------|------------|
| Pakki Sai Kaushik | Core Ingestion & Upstream Sink | `SRC_GRPC`, `SINK_UPSTREAM`, mTLS |
| Muvvala Sairam Suhas | Legacy Integration & Dynamic Config | `SRC_HTTP`, Legacy APIs, Hot-Reload |
| Kasturi Sai Rishi, Gopi Charan | Categorization & Normalization | `T0`, `T1`, Edge Schema, Integration |
| Krapa Sandeep | Security & PII Masking | `T2`, Regex, DPDPA/PCI Compliance |
| Jakkala Naga Rohith Kumar | Resilience & Resource Limits | Buffers, Resource Limits, Chaos Tests |

## Repository Structure

```
├── docker-compose.yml      # ROOT — Unified compose: edge + ingestion + portal (all services)
├── Makefile                # ROOT — Single entry point for the full platform
├── INTEGRATION_GUIDE.md    # How classmates integrate the sidecar edge agent
├── SRS.tex                 # Software Requirements Specification
│
├── scripts/
│   └── generate-e2e-data.py # Multi-tenant OTLP data generator for full-pipeline testing
│
├── vector-pipeline/        # Edge Agent (Data Acquiring Layer)
│   ├── vector.toml          # Main Vector edge agent config
│   ├── configs.d/           # Dynamic hot-reload configs (legacy HTTP)
│   ├── docker-compose.yml   # Edge agent standalone stack
│   ├── docker-compose.sidecar.yml  # Drop-in sidecar for external apps
│   ├── dummy-lb/            # mTLS upstream sink simulator
│   ├── legacy-server/       # Mock legacy JSON API
│   └── ...
│
├── ingestion-layer/        # Ingestion & Stream Processing
│   ├── envoy/               # L4/L7 load balancer
│   ├── vector-aggregator/   # Stateless aggregation tier + VRL transforms
│   ├── redpanda/            # Kafka broker + topic init scripts
│   ├── clickhouse/          # Cold path storage (schemas, MV, bloom filters)
│   ├── flink/               # Hot path stream processing (Java 17)
│   ├── monitoring/          # Prometheus, Grafana, Alertmanager
│   ├── tests/               # Integration tests (pytest)
│   └── Makefile             # Ingestion-layer-only build/test targets
│
├── Prototype_Frontend/     # Next.js 16 Observability Frontend (port 4000)
│   ├── app/                 # App Router pages (logs, dashboard, alerts, metrics, traces)
│   ├── components/          # shadcn/ui components (LogTable, Histogram, FilterBar, …)
│   ├── lib/api/             # Server-side query helpers (ClickHouse, Prometheus, Alertmanager)
│   └── package.json         # Next 16, React 19, Recharts, Radix UI
│
└── portal/                 # Lightweight nginx portal (port 7000)
    ├── index.html           # Static SPA with Grafana dashboard embeds
    ├── nginx.conf           # Reverse proxy to ClickHouse & Alertmanager
    └── docker-compose.yml   # Standalone portal compose
```

## Data Flow

1. **Edge Agent** receives telemetry via OTLP gRPC/HTTP (:4317/:4318), legacy syslog (:5140), legacy TCP (:9001), and HTTP polling
2. **T0 Filter** — drops DEBUG/empty events, tags source type and category
3. **T1 Normalize** — maps all formats to Universal Telemetry Schema (5-tier, 20+ fields)
4. **T2 PII Mask** — regex-based redaction (Aadhaar, PAN, email, cards, JWT, passwords, etc.)
5. **TCP:9000** → Edge agent pushes normalized JSON to the ingestion layer (aggregator aliased as `dummy-lb`)
6. **Envoy LB** — routes gRPC/HTTP2 traffic to Vector Aggregator
7. **Vector Aggregator** — context validation, ML feature extraction, tail-based sampling, intelligent routing
8. **Redpanda** — durable Kafka topics: `telemetry-hot`, `telemetry-cold`, `telemetry-dlq`, `telemetry-ml-features`, `alerts-critical`
9. **ClickHouse** (cold path) — Kafka Engine → Materialized View → MergeTree with bloom filters + RED metrics MV
10. **Flink** (hot path) — windowed aggregation → `telemetry-ml-features` + `alerts-critical`
11. **ML Pipeline** — consumes only `telemetry-ml-features` and stores processed vectors in Milvus
<!-- removed ml-enrichment -->
12. **Prototype_Frontend** — Next.js frontend queries ClickHouse (logs/traces), Prometheus (metrics), Alertmanager (alerts), and Flink (job status) with per-tenant filtering and 30 s auto-refresh

## Quick Start

### Prerequisites

- Docker & Docker Compose
- Python 3.10+ (`pip install requests`)
- Node.js 20+ & pnpm (for `Prototype_Frontend` only)
- GNU Make

### Run the full platform (recommended)

```bash
# From the repository root
make up              # Build all images and start every service
make health          # Verify all services are healthy
make generate        # Send 500 synthetic OTLP events through the pipeline
make generate-demo   # Send 2 000 multi-tenant events (5 tenants)
```

### Run with OTel demo traffic generator

```bash
make up-demo         # Starts all services + the OTel telemetrygen sidecar
```

### Run integration tests

```bash
make test            # Runs ingestion-layer/tests/ via pytest
```

### Start the Next.js frontend (development)

```bash
cd Prototype_Frontend
pnpm install
pnpm dev             # Starts on http://localhost:4000
```

### Run individual layers

```bash
# Edge agent only
cd vector-pipeline && docker compose up -d

# Ingestion layer only
cd ingestion-layer && make up && make test
```

### Port conflict mitigation

- `REDPANDA_CONSOLE_HOST_PORT` defaults to `8080` (Redpanda Console)
- `LEGACY_SERVER_HOST_PORT` defaults to `8084` in both unified and standalone edge compose files

If a host port is occupied, override at runtime:

```bash
REDPANDA_CONSOLE_HOST_PORT=28080 LEGACY_SERVER_HOST_PORT=28084 docker compose up -d
```

### Key URLs

| Service | URL | Notes |
|---------|-----|-------|
| OTLP gRPC (edge) | `localhost:4317` | Send telemetry here |
| OTLP HTTP (edge) | `localhost:4318` | |
| Edge Agent API | http://localhost:8688/health | Remapped from 8686 |
| Vector Aggregator API | http://localhost:8686/health | |
| Envoy Admin | http://localhost:9901/ready | |
| Redpanda Console | http://localhost:${REDPANDA_CONSOLE_HOST_PORT:-8080} | Kafka topic UI |
| ClickHouse HTTP | http://localhost:8123 | SQL queries |
| Milvus gRPC | `localhost:${MILVUS_PORT:-19530}` | Vector storage for processed ML vectors |
| Flink Web UI | http://localhost:8081 | Job dashboard |
| Prometheus | http://localhost:9090 | |
| Grafana | http://localhost:3000 | admin / admin |
| Alertmanager | http://localhost:9093 | |
| Portal (nginx) | http://localhost:7000 | Grafana embeds |
| Prototype_Frontend | http://localhost:4000 | Next.js UI (pnpm dev) |

## Prototype_Frontend

`Prototype_Frontend/` is a full-stack Next.js 16 / React 19 observability dashboard that connects directly to the running backend services.

### Pages

| Route | Description |
|-------|-------------|
| `/logs` | Full-text log search with histogram, service/level filters, and live ClickHouse queries |
| `/dashboard` | Summary stats, throughput timeseries, service health table, and recent activity feed |
| `/alerts` | Active alert list from Alertmanager with severity badges and source links |
| `/metrics` | CPU, memory, request rate, and latency charts from Prometheus |
| `/traces` | Trace explorer with ClickHouse-backed span search |
| `/settings` | Tenant and connection configuration |

### Key design decisions

- **Live / mock fallback** — every API route returns `{ source: "live" | "mock", data: … }`. If the backend is unavailable the UI silently falls back to mock data so the frontend is always runnable without Docker.
- **Multi-tenant** — a `TenantContext` (persisted to `localStorage`) scopes all ClickHouse queries to the selected tenant (`team-alice` … `team-echo`).
- **Server-side queries** — ClickHouse, Prometheus, and Alertmanager are queried from Next.js API routes, never from the browser, keeping credentials and CORS entirely server-side.
- **Auto-refresh** — all data views refresh every 30 seconds.

### Backend endpoints (configured via env vars or defaults)

| Variable | Default | Service |
|----------|---------|---------|
| `CLICKHOUSE_URL` | `http://localhost:8123` | ClickHouse HTTP API |
| `PROMETHEUS_URL` | `http://localhost:9090` | Prometheus |
| `ALERTMANAGER_URL` | `http://localhost:9093` | Alertmanager |
| `FLINK_URL` | `http://localhost:8081` | Flink REST API |
| `GRAFANA_URL` | `http://localhost:3000` | Grafana |

## Universal Telemetry Schema

All events conform to a 5-tier schema:

| Tier | Fields |
|------|--------|
| **1. Identity** | `timestamp`, `trace_id`, `span_id`, `parent_span_id`, `service_name`, `service_version` |
| **2. Classification** | `severity_text`, `severity_number`, `category`, `source_type`, `signal_type`, `status_code` |
| **3. Content** | `body`, `error_class` |
| **4. Context** | `host_name`, `environment`, `deployment_id`, `duration_ms` |
| **5. Pipeline** | `pipeline_ts`, `pii_masked`, `schema_version` |

Aggregator-added enrichments: `is_anomalous`, `anomaly_reason`, `is_metric`, `is_security_flag`, `is_invalid`, `ml_features`, `aggregator_received_at`.

## Port Reference

| Service | External Port | Internal Port | Notes |
|---------|---------------|---------------|-------|
| Vector Edge OTLP gRPC | 4317 | 4317 | Primary telemetry intake |
| Vector Edge OTLP HTTP | 4318 | 4318 | |
| Vector Edge Syslog | 5140 | 5140 | |
| Vector Edge TCP JSON | 9001 | 9001 | |
| Vector Edge API | **8688** | 8686 | Remapped to avoid aggregator clash |
| Legacy Mock Server | `${LEGACY_SERVER_HOST_PORT:-8084}` | 8084 | Host port is configurable |
| Envoy Ingress | 10000 | 10000 | |
| Envoy Admin | 9901 | 9901 | |
| Vector Aggregator API | 8686 | 8686 | |
| Vector Aggregator OTLP gRPC | **14317** | 4317 | External port remapped |
| Vector Aggregator HTTP JSON | 8687 | 8687 | |
| Redpanda Kafka (external) | 19092 | 9092 | |
| Redpanda Console | `${REDPANDA_CONSOLE_HOST_PORT:-8080}` | 8080 | Host port is configurable |
| Redpanda Admin | 9644 | 9644 | |
| ClickHouse HTTP | 8123 | 8123 | |
| ClickHouse Native TCP | **19000** | 9000 | Remapped; port 9000 used by aggregator |
| Flink JobManager UI | 8081 | 8081 | |
| Prometheus | 9090 | 9090 | |
| Grafana | 3000 | 3000 | |
| Alertmanager | 9093 | 9093 | |
| Portal (nginx) | 7000 | 80 | |
| Prototype_Frontend (dev) | 4000 | — | `pnpm dev` |

## Makefile Reference (root)

| Target | Description |
|--------|-------------|
| `make up` | Build all images and start the complete platform |
| `make up-demo` | Start platform + OTel demo traffic generator |
| `make down` | Stop all services |
| `make restart` | `down` then `up` |
| `make health` | Run health checks across all services |
| `make status` | `docker compose ps` |
| `make logs` | Tail logs from all services |
| `make logs-edge` | Tail edge agent logs only |
| `make logs-agg` | Tail aggregator logs only |
| `make generate` | Send 500 synthetic events through the full pipeline |
| `make generate-demo` | Send 2 000 multi-tenant events (5 tenants) |
| `make test` | Run ingestion-layer integration tests (pytest) |
| `make clean` | Remove all containers and volumes |

## Testing

| Suite | Location | Scope |
|-------|----------|-------|
| Vector Unit Tests | `vector-pipeline/vector.toml` (`[[tests]]`) | Edge transforms (T0/T1/T2) |
| Ingestion Integration | `ingestion-layer/tests/` | Aggregator routing, ClickHouse, Flink |
| E2E Data Generator | `scripts/generate-e2e-data.py` | Full pipeline smoke test with ClickHouse verification |

See each subfolder's README for detailed test descriptions.

## License

Academic project — Software Engineering, Spring 2026.
