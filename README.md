# IDOP — Intelligence-Driven Observability Platform (Collection Layer)

**Team G17** — Software Engineering Final Project

> End-to-end telemetry collection system: from edge agents ingesting OTel and legacy sources, through a stateless aggregation tier, into durable Kafka-backed storage with real-time stream processing.

---

## Architecture

```
                          ┌──────────────────────────────────────────────────────┐
                          │              INGESTION LAYER (Sprint 2)              │
                          │                                                      │
 ┌───────────────────┐    │  ┌─────────┐    ┌─────────────────┐    ┌──────────┐ │
 │  EDGE AGENT (S1)  │    │  │ Envoy   │    │ Vector          │    │ Redpanda │ │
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
├── vector-pipeline/        # Sprint 1 — Edge Agent (Data Acquiring Layer)
│   ├── vector.toml          # Main Vector edge agent config
│   ├── configs.d/           # Dynamic hot-reload configs (legacy HTTP)
│   ├── docker-compose.yml   # Edge agent stack
│   ├── dummy-lb/            # mTLS upstream sink simulator
│   ├── legacy-server/       # Mock legacy JSON API
│   └── ...
│
├── ingestion-layer/        # Sprint 2 — Ingestion & Stream Processing
│   ├── docker-compose.yml   # Full ingestion stack
│   ├── envoy/               # L4/L7 load balancer
│   ├── vector-aggregator/   # Stateless aggregation tier + VRL transforms
│   ├── redpanda/            # Kafka broker + topic init scripts
│   ├── clickhouse/          # Cold path storage (schemas, MV, bloom filters)
│   ├── flink/               # Hot path stream processing (Java)
│   ├── monitoring/          # Prometheus, Grafana, Alertmanager
│   ├── tests/               # Ingestion-layer-only integration tests
│   └── Makefile
│
├── integration/            # Combined Edge + Ingestion integration tests
│   ├── docker-compose.yml   # Full combined stack on one network
│   ├── vector-aggregator-integration.yaml
│   ├── tests/               # End-to-end test suite (pytest)
│   └── Makefile
│
└── SRS.tex                 # Software Requirements Specification
```

## Data Flow

1. **Edge Agent** receives telemetry via OTLP gRPC/HTTP (:4317/:4318), legacy syslog (:5140), legacy TCP (:9001), and HTTP polling
2. **T0 Filter** — drops DEBUG/empty events, tags source type and category
3. **T1 Normalize** — maps all formats to Universal Telemetry Schema (5-tier, 20+ fields)
4. **T2 PII Mask** — regex-based redaction (Aadhaar, PAN, email, cards, JWT, passwords, etc.)
5. **TCP:9000** → Edge agent pushes normalized JSON to the ingestion layer
6. **Envoy LB** — routes gRPC/HTTP2 traffic to Vector Aggregator
7. **Vector Aggregator** — context validation, ML feature extraction, tail-based sampling, intelligent routing
8. **Redpanda** — durable Kafka topics: `telemetry-hot`, `telemetry-cold`, `telemetry-dlq`
9. **ClickHouse** (cold path) — Kafka Engine → Materialized View → MergeTree with bloom filters
10. **Flink** (hot path) — windowed aggregation → `telemetry-ml-features` + `alerts-critical`

## Quick Start

### Prerequisites

- Docker & Docker Compose
- Python 3.10+
- GNU Make

### Run the Edge Agent only (Sprint 1)

```bash
cd vector-pipeline
docker compose up -d
```

### Run the Ingestion Layer only (Sprint 2)

```bash
cd ingestion-layer
make up
make test
```

### Run the Full Integration Stack (Edge + Ingestion)

```bash
cd integration
make install-deps   # Install Python test dependencies
make up             # Build & start all 12+ services
make health         # Verify all services healthy
make test           # Run 25+ integration tests
```

### Key URLs (Integration Stack)

| Service | URL |
|---------|-----|
| Edge Agent API | http://localhost:8686/health |
| Vector Aggregator API | http://localhost:18686/health |
| Envoy Admin | http://localhost:9901/ready |
| Redpanda Console | http://localhost:8080 |
| ClickHouse HTTP | http://localhost:8123 |
| Flink Web UI | http://localhost:8081 |
| Prometheus | http://localhost:9090 |

## Universal Telemetry Schema

All events conform to a 5-tier schema:

| Tier | Fields |
|------|--------|
| **1. Identity** | `timestamp`, `trace_id`, `span_id`, `parent_span_id`, `service_name`, `service_version` |
| **2. Classification** | `severity_text`, `severity_number`, `category`, `source_type`, `signal_type`, `status_code` |
| **3. Content** | `body`, `error_class` |
| **4. Context** | `host_name`, `environment`, `deployment_id`, `duration_ms` |
| **5. Pipeline** | `pipeline_ts`, `pii_masked`, `schema_version` |

## Testing

| Suite | Location | Scope |
|-------|----------|-------|
| Vector Unit Tests | `vector-pipeline/vector.toml` (`[[tests]]`) | Edge transforms (T0/T1/T2) |
| Ingestion Integration | `ingestion-layer/tests/` | Aggregator routing, ClickHouse, Flink |
| **Full E2E Integration** | `integration/tests/` | Edge → Aggregator → Kafka → ClickHouse |

See each subfolder's README for detailed test descriptions.

## License

Academic project — Software Engineering, Spring 2026.
