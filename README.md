# IDOP - Intelligence-Driven Observability Platform (Collection Layer)

**Team G17** - Software Engineering Final Project

> End-to-end telemetry collection system: from edge agents ingesting OTel and legacy sources, through a stateless aggregation tier, into durable Kafka-backed storage with real-time stream processing and ML-powered anomaly detection - all observable through a full-stack Next.js frontend.

---

## Architecture

```
 ┌───────────────────┐     ┌──────────────────────────────────────────────────────────────┐
 │  EDGE AGENT       │     │                    INGESTION LAYER                           │
 │                   │     │                                                              │
 │ • OTLP gRPC/HTTP  │     │  ┌─────────┐    ┌─────────────────┐    ┌───────────────────┐ │
 │ • Legacy HTTP Poll│────▶│  │ Envoy   │───▶│ Vector          │───▶│ Redpanda (Kafka)  │ │
 │ • Legacy Syslog   │     │  │ LB      │    │ Aggregator      │    │                   │ │
 │ • Legacy TCP      │     │  └─────────┘    │                 │    │ • telemetry-hot   │ │
 │                   │     │                 │ • Validation    │    │ • telemetry-cold  │ │
 │ T0: Filter        │     │                 │ • ML Features   │    │ • telemetry-dlq   │ │
 │ T1: Normalize     │     │                 │ • Tail Sampling │    │ • ml-features     │ │
 │ T2: PII Mask      │     │                 │ • Routing       │    │ • ml-predictions  │ │
 │ Buffer → TCP:9000 │     │                 └─────────────────┘    │ • alerts-critical │ │
 └───────────────────┘     │                                        └────────┬──────────┘ │
                           │                    ┌───────────────────────┬────┘            │
                           │               ┌────▼───────┐         ┌─────▼─────┐           │
                           │               │ ClickHouse │         │   Flink   │           │
                           │               │ Cold Path  │         │           │           │
                           │               │ MergeTree  │         │ Hot Path  │◀────┐     │
                           │               │ + ML Pred  │◀─MV───  │ ML Enrich │     │     │
                           │               └────────────┘         └─────┬─────┘     │     │
                           │                                            │           │     │
                           │  ┌─────────────────────────────────────────▼───────────┘     │
                           │  │          ML SERVICE (FastAPI)                       │     │
                           │  │  ┌─────────────────────────────────────────────┐    │     │
                           │  │  │ /enrich-log    │ /predict                   │    │     │
                           │  │  │ • Drain        │ • LightGBM Risk (binary)   │    │     │
                           │  │  │ • MiniLM Embed │ • LightGBM Cause (8-class) │    │     │
                           │  │  │ • IsoForest    │ • LightGBM Latency (reg)   │    │     │
                           │  │  └────────┬───────┴────────────────────────────┘    │     │
                           │  │           │                                         │     │
                           │  │     ┌─────▼─────┐     ┌───────┐                     │     │
                           │  │     │  Milvus   │     │ Redis │ (feature store)     │     │
                           │  │     │  Vectors  │     └───────┘                     │     │
                           │  │     └───────────┘                                   │     │
                           │  └─────────────────────────────────────────────────────┘     │
                           └──────────────────────────────────────────────────────────────┘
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
├── docker-compose.yml          # ROOT - Unified compose: edge + ingestion + portal (+ optional bundled ML profile)
├── Makefile                    # ROOT - Single entry point for the full platform
├── INTEGRATION_GUIDE.md        # How classmates integrate the sidecar edge agent
├── SRS.tex                     # Software Requirements Specification
│
├── scripts/
│   ├── generate-e2e-data.py    # Multi-tenant OTLP data generator for full-pipeline testing
│   └── test_e2e_full.py        # Comprehensive 27-test E2E pipeline validator
│
├── vector-pipeline/            # Edge Agent (Data Acquiring Layer)
│   ├── vector.toml             # Main Vector edge agent config
│   ├── configs.d/              # Dynamic hot-reload configs (legacy HTTP)
│   │   └── legacy.toml         # Legacy HTTP polling source config
│   ├── legacy-server/          # Mock legacy JSON API
│   └── ...
│
├── ingestion-layer/            # Ingestion and Stream Processing
│   ├── envoy/                  # L4/L7 load balancer (Envoy)
│   ├── vector-aggregator/      # Stateless aggregation tier + VRL transforms
│   │   └── vrl/                # VRL scripts: validation, feature extraction, sampling
│   ├── redpanda/               # Kafka broker + topic init scripts (6 topics)
│   ├── clickhouse/             # Cold path storage (schemas, MV, bloom filters, ML predictions)
│   │   └── schemas/            # 9 SQL migration scripts (001–009)
│   ├── flink/                  # Hot path stream processing (Java 17)
│   │   └── src/.../jobs/       # HotPathJob + LogMLEnrichmentJob
│   ├── monitoring/             # Prometheus, Grafana, Alertmanager
│   ├── tests/                  # Integration tests (pytest)
│   └── Makefile                # Ingestion-layer-only build/test targets
│
├── ml-pipeline/                # Standalone ML pipeline entity
│   ├── docker-compose.yml      # ML-only stack (ml-service + milvus + redis)
│   ├── README.md               # ML deployment and connectivity guide
│   └── ml-service/             # ML inference + training (FastAPI / Python)
│       ├── app.py              # FastAPI: /enrich-log, /predict, /health, /model-info
│       ├── train.py            # LightGBM training pipeline (3 models)
│       ├── drain.py            # Streaming Drain log template miner
│       ├── milvus_store.py     # Milvus vector sink for embeddings
│       ├── feature_store.py    # Redis-backed rolling feature store
│       └── drift_monitor.py    # Evidently AI drift detection
│
├── Prototype_Frontend/         # Next.js 16 Observability Frontend (port 4000)
│   ├── app/                    # App Router pages (logs, dashboard, alerts, metrics, traces)
│   ├── components/             # shadcn/ui components
│   ├── lib/api/                # Server-side query helpers
│   └── package.json            # Next 16, React 19, Recharts, Radix UI
│
└── portal/                     # Lightweight nginx portal (port 7000)
    ├── index.html              # Static SPA with Grafana dashboard embeds
    └── nginx.conf              # Reverse proxy to ClickHouse & Alertmanager
```

## Data Flow

1. **Edge Agent** receives telemetry via OTLP gRPC/HTTP (:4317/:4318), legacy syslog (:5140), legacy TCP (:9001), and HTTP polling
2. **T0 Filter** - drops DEBUG/empty events, tags source type and category
3. **T1 Normalize** - maps all formats to Universal Telemetry Schema (5-tier, 20+ fields)
4. **T2 PII Mask** - regex-based redaction (Aadhaar, PAN, email, cards, JWT, passwords, etc.)
5. **TCP:9000** → Edge agent pushes normalized JSON to the ingestion layer (aggregator aliased as `dummy-lb`)
6. **Envoy LB** - routes gRPC/HTTP2 traffic to Vector Aggregator
7. **Vector Aggregator** - context validation → ML feature extraction (VRL) → tail-based sampling → intelligent routing
8. **Redpanda** - durable Kafka topics: `telemetry-hot`, `telemetry-cold`, `telemetry-dlq`, `telemetry-ml-features`, `ml-predictions`, `alerts-critical`
9. **ClickHouse** (cold path) - Kafka Engine → Materialized View → MergeTree with bloom filters + RED metrics MV
10. **Flink Hot Path** - windowed aggregation of `telemetry-hot` → `alerts-critical`
11. **Flink ML Enrichment** - reads `telemetry-ml-features` → calls ML Service `/predict` → writes to `ml-predictions`
12. **ML Service `/predict`** - LightGBM inference: incident risk (binary), root cause (8-class), latency forecast (regression)
13. **ML Service `/enrich-log`** - per-log enrichment: Drain template extraction → MiniLM-L6-v2 semantic embedding → IsolationForest anomaly scoring → Milvus vector storage
14. **Milvus** - stores 388-dim fused vectors (384 semantic + 4 context features) for ANN similarity search
15. **ClickHouse ML Predictions** - `ml-predictions` topic → Kafka Engine → MV → `telemetry.ml_predictions` MergeTree (30-day TTL)
16. **Prototype_Frontend** - Next.js frontend queries ClickHouse (logs/traces/predictions), Prometheus (metrics), Alertmanager (alerts), and Flink (job status) with per-tenant filtering and 30 s auto-refresh

## Quick Start

### Prerequisites

- Docker & Docker Compose
- Python 3.10+ (`pip install requests`)
- Node.js 20+ & pnpm (for `Prototype_Frontend` only)
- GNU Make

### Run the full platform (collector + ingestion + frontend)

```bash
# From the repository root
make up              # Build all images and start every service
make health          # Verify all services are healthy
make generate        # Send 500 synthetic OTLP events through the pipeline
make generate-demo   # Send 500 000 multi-tenant events (5 tenants)
```

### Run ML as a separate entity (recommended split architecture)

```bash
# 1) Start standalone ML pipeline
docker compose -f ml-pipeline/docker-compose.yml up -d --build

# 2) Point ingestion/flink ML calls to ML endpoint
export ML_SERVICE_URL=http://host.docker.internal:8000

# 3) Start collector + ingestion + frontend stack (without bundled ML)
make up
```

For ML on a different server, set:

```bash
export ML_SERVICE_URL=http://<ml-server-ip>:8000
```

Standalone ML docs are in `ml-pipeline/README.md`.

### Run with OTel demo traffic generator

```bash
make up-demo         # Starts all services + the OTel telemetrygen sidecar
```

### Optional: run bundled ML in the same compose project

```bash
docker compose --profile bundled-ml up -d
```

### Train ML models

```bash
docker exec idop-ml-service python train.py --model-dir /models
```

Trains three LightGBM models (risk classifier, root cause classifier, latency regressor) using ClickHouse historical data or synthetic fallback (60K samples). Model artifacts are persisted to the `/models` Docker volume.

### Run integration tests

```bash
make test            # Runs ingestion-layer/tests/ via pytest
```

### Run full E2E pipeline test

```bash
python3 scripts/test_e2e_full.py   # 27 tests across all components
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
| ML Service | http://localhost:8000 | `/enrich-log`, `/predict`, `/health`, `/model-info` |
| Flink Web UI | http://localhost:8081 | Job dashboard (2 jobs: Hot Path + ML Enrichment) |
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

- **Live / mock fallback** - every API route returns `{ source: "live" | "mock", data: … }`. If the backend is unavailable the UI silently falls back to mock data so the frontend is always runnable without Docker.
- **Multi-tenant** - a `TenantContext` (persisted to `localStorage`) scopes all ClickHouse queries to the selected tenant (`team-alice` … `team-echo`).
- **Server-side queries** - ClickHouse, Prometheus, and Alertmanager are queried from Next.js API routes, never from the browser, keeping credentials and CORS entirely server-side.
- **Auto-refresh** - all data views refresh every 30 seconds.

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

## ML Pipeline

The ML pipeline operates at two levels:

### Per-Log Enrichment (`/enrich-log`)

Real-time, per-event processing with a fail-open design (never blocks ingestion):

| Stage | Component | Output |
|-------|-----------|--------|
| Template Extraction | Streaming Drain algorithm | `template_id` - stable hash of generalized log pattern |
| Semantic Embedding | `all-MiniLM-L6-v2` (384-dim) | Dense vector capturing log meaning |
| Feature Fusion | Embedding + context (latency, status, severity, error) | 388-dim fused vector |
| Anomaly Scoring | IsolationForest + frequency z-score | `anomaly_score` [0,1], `is_anomalous` flag |
| Vector Storage | Milvus (COSINE index) | ANN-searchable vector for similarity retrieval |

### Windowed Prediction (`/predict`)

Flink aggregates telemetry into 5-minute windows per (tenant, service) and calls the ML service with a 49-feature vector:

| Model | Type | Output | Metric |
|-------|------|--------|--------|
| **Incident Risk** | LightGBM binary classifier (calibrated) | `risk_score` [0,1], `risk_level` | ROC-AUC = 1.000 |
| **Root Cause** | LightGBM 8-class classifier (calibrated) | `predicted_class`, `class_confidence` | F1-macro = 1.000 |
| **Latency Forecast** | LightGBM regressor | `latency_forecast_ms`, `slo_breach` flag | MAE = 8.6ms, R² = 0.991 |

**Root cause classes**: `normal`, `high_error_rate`, `high_latency`, `gc_pressure`, `connection_failure`, `security_event`, `exception_detected`, `critical_severity`

**Training**: `train.py` loads historical windowed aggregates from ClickHouse (primary) or generates 60K synthetic samples (fallback). Models are persisted to `/models` Docker volume and hot-loaded by the inference service.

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
| ML Service (nginx LB) | 8000 | 8000 | `/enrich-log`, `/predict`, `/health` |
| Milvus gRPC | `${MILVUS_PORT:-19530}` | 19530 | Vector database |
| Milvus HTTP | `${MILVUS_HTTP_PORT:-9091}` | 9091 | Health check |
| Flink JobManager UI | 8081 | 8081 | |
| Prometheus | 9090 | 9090 | |
| Grafana | 3000 | 3000 | |
| Alertmanager | 9093 | 9093 | |
| Portal (nginx) | 7000 | 7000 | |
| Prototype_Frontend (dev) | 4000 | - | `pnpm dev` |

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
| **Full E2E Pipeline** | `scripts/test_e2e_full.py` | **27 tests** across all components (see below) |

### Full E2E Test Coverage (`scripts/test_e2e_full.py`)

| Category | Tests | What is verified |
|----------|-------|------------------|
| Service Health | 11 | All containers respond on health endpoints |
| Redpanda Topics | 1 | All 6 required topics exist |
| Data Ingestion | 1 | Events accepted by Vector Aggregator |
| ClickHouse Storage | 4 | Tables exist, cold path rows, ML predictions table |
| ML Enrich-Log | 1 | Drain + MiniLM embedding + IsolationForest + Milvus store |
| ML Predict | 2 | Normal → low risk; Anomalous → high risk + correct root cause |
| ML Health/Model | 3 | Health endpoint, model info, LightGBM artifacts loaded |
| Milvus Vectors | 2 | Milvus health + vector storage confirmed |
| Redpanda Data Flow | 1 | Cold topic data accessible |
| Flink Jobs | 1 | 2 Flink jobs in RUNNING state |

```bash
python3 scripts/test_e2e_full.py
# Expected: TEST SUMMARY: 27/27 passed, 0 failed
```

See each subfolder's README for detailed test descriptions.

## License

Academic project - Software Engineering, Spring 2026.
