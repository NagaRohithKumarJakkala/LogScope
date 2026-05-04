# IDOP Ingestion Layer — Sprint 2

> Intelligence-Driven Observability Platform — Ingestion & Stream Processing Module

## Architecture Overview

```
Edge Agents ──→ Envoy LB ──→ Vector Aggregator ──→ Redpanda ──┬──→ ClickHouse (Cold Path)
                                  │                            │
                              VRL Transforms:                  └──→ Flink (Hot Path)
                              • Context Validation                   │
                              • Feature Translation                  ├──→ telemetry-ml-features ──→ ML Pipeline ──→ Milvus
                              • Tail-Based Sampling                  └──→ alerts-critical
                              • Intelligent Routing

<!-- removed ml-enrichment -->
```

### Data Flow

| Path | Route | Purpose |
|------|-------|---------|
| **Hot** | `telemetry-hot` → Flink → ML Features / Alerts | Anomalous traces, metrics, security events |
| **Cold** | `telemetry-cold` → ClickHouse Kafka Engine → MergeTree | Structured logs, normal traces |
| **ML** | `telemetry-ml-features` → ML service → Milvus | Vectorization + anomaly enrichment |
| **DLQ** | `telemetry-dlq` | Invalid/malformed events (7-day retention) |

## Folder Structure

```
ingestion-layer/
├── docker-compose.yml          # Full stack orchestration
├── .env.example                # Environment configuration template
├── Makefile                    # Build/run/test shortcuts
│
├── envoy/                      # L4/L7 Load Balancer (Ingestion Entry Point)
│   ├── Dockerfile
│   └── envoy.yaml              # Envoy proxy config with gRPC/HTTP2 routing
│
├── vector-aggregator/          # Stateless Ingestion Tier
│   ├── Dockerfile
│   ├── vector.yaml             # Main Vector config (sources → transforms → sinks)
│   └── vrl/                    # Vector Remap Language transforms
│       ├── context_validation.vrl    # REQ-2.6: Enforce trace_id, timestamps
│       ├── feature_translation.vrl   # ML feature extraction (GC, errors, latency)
│       └── tail_sampling.vrl         # Anomaly flagging & probabilistic sampling
│
├── redpanda/                   # Durable Message Buffer (Kafka-compatible)
│   ├── console-config.yaml     # Redpanda Console UI config
│   └── scripts/
│       └── create-topics.sh    # Topic creation with configured partitions/retention
│
├── flink/                      # Hot Path Stream Processing (Java 17)
│   ├── Dockerfile
│   ├── pom.xml                 # Maven build with Flink 1.19 + Kafka connector
│   └── src/main/java/com/idop/flink/
│       ├── FlinkJobMain.java           # Entry point
│       ├── jobs/
│       │   ├── HotPathJob.java         # REQ-2.5: Tumbling windows, error rates
│       │   └── LogMLEnrichmentJob.java # removed ml-enrichment
│       ├── functions/
│       │   ├── ErrorRateAggregator.java      # 1-min windowed aggregation + alerts
│       │   ├── AnomalyContextEnricher.java   # REQ-2.7: ClickHouse context lookup
│       │   └── TelemetryTimestampExtractor.java  # REQ-2.10: Event-time extraction
│       ├── models/
│       │   ├── TelemetryEvent.java     # Input event POJO
│       │   ├── AlertEvent.java         # Alert side output
│       │   └── MLFeaturePayload.java   # Enriched ML feature bundle
│       └── serialization/
│           ├── TelemetryDeserializer.java
│           ├── MLFeatureSerializer.java
│           └── AlertSerializer.java
│
├── clickhouse/                 # Cold Path Analytical Storage
│   ├── Dockerfile
│   ├── config.xml              # Server config (Kafka integration, query limits)
│   ├── users.xml               # RBAC (default + grafana_reader)
│   └── schemas/                # Auto-applied on container init
│       ├── 001_create_databases.sql
│       ├── 002_kafka_engine.sql          # REQ-2.4: Kafka consumer engine
│       ├── 003_telemetry_table.sql       # MergeTree with TTL + partitioning
│       ├── 004_materialized_view.sql     # Kafka → MergeTree pipeline
│       └── 005_bloom_filter_and_red_metrics.sql  # REQ-4.3 + RED metrics MV
│
├── scripts/
│   ├── health-check.sh         # Service health verification
│   └── generate-test-data.py   # Synthetic telemetry generator
│
├── tests/                      # Integration & E2E tests (pytest)
│   ├── conftest.py             # Shared fixtures & helpers
│   ├── requirements.txt
│   ├── test_routing.py         # Hot/Cold/DLQ routing verification
│   ├── test_clickhouse_ingestion.py  # Cold path storage tests
│   └── test_e2e_pipeline.py    # Full pipeline integration tests
│
└── monitoring/
    ├── prometheus/
    │   └── prometheus.yml      # Scrape configs for all services
    ├── grafana/
    │   ├── provisioning/
    │   │   ├── datasources.yml # Prometheus + ClickHouse datasources
    │   │   └── dashboards.yml
    │   └── dashboards/
    │       └── ingestion-overview.json  # Pre-built dashboard
    └── alertmanager/
        └── alertmanager.yml    # Alert routing rules
```

## Requirements Traceability

| Requirement | Component | File(s) |
|-------------|-----------|---------|
| REQ-2.1 (Data Type Routing) | Vector Aggregator | `vector.yaml`, `tail_sampling.vrl` |
| REQ-2.2 (Partitioning) | Redpanda | `create-topics.sh`, `vector.yaml` (key_field) |
| REQ-2.3 (Durability) | Redpanda | `create-topics.sh` (replicas, acks) |
| REQ-2.4 (Cold Consumer) | ClickHouse | `002_kafka_engine.sql`, `004_materialized_view.sql` |
| REQ-2.5 (Hot Consumer & Windows) | Flink | `HotPathJob.java`, `ErrorRateAggregator.java` |
| REQ-2.6 (Feature Eval & Sampling) | Vector Aggregator | `context_validation.vrl`, `feature_translation.vrl` |
| REQ-2.7 (Anomaly Context Lookup) | Flink | `AnomalyContextEnricher.java` |
| REQ-2.8 (RCP Output) | Flink | `HotPathJob.java` → `telemetry-ml-features` |
| REQ-2.9 (Offset Commits) | ClickHouse + Flink | Kafka Engine auto-commit, Flink checkpoints |
| REQ-2.10 (Event-Time Watermarking) | Flink | `TelemetryTimestampExtractor.java`, 60s grace |
| REQ-2.11 (Dead Letter Queue) | Vector Aggregator | `vector.yaml` → `telemetry-dlq` |
| REQ-4.2 (Sorted Partitioning) | ClickHouse | `003_telemetry_table.sql` |
| REQ-4.3 (Bloom Filters) | ClickHouse | `005_bloom_filter_and_red_metrics.sql` |
| REQ-4.4 (Vector DB Storage) | ML Service + Milvus | `ml-service/milvus_store.py`, `ml-service/app.py`, `docker-compose.yml` |

## Quick Start

```bash
# 1. Copy environment config
cp .env.example .env

# 1.1 Set ML endpoint (separate ML pipeline by default)
# same host: http://host.docker.internal:8000
# remote host: http://<ml-server-ip>:8000
export ML_SERVICE_URL=http://host.docker.internal:8000

# 2. Build and start all services
make build
make up

# 3. Create Redpanda topics
make topics

# 4. Verify everything is healthy
make health

# 5. Build and deploy the Flink job
make flink-deploy

# 6. Generate test data
make generate-data

# 7. Run integration tests
make test
```

### Optional: Bundled ML in same compose

ML services are profile-gated. To run ML (Redis + Milvus + ml-service) in this same compose project:

```bash
make up-bundled-ml
```

To run ML as a separate entity, use:

```bash
docker compose -f ../ml-pipeline/docker-compose.yml up -d --build
```

## ML Ops Runbook (Redis + Shadow Eval + Drift)

This runbook covers day-2 operations for the upgraded ML serving architecture.

### 1) Service Bring-Up

The default stack now includes:
- Redis online feature store (`redis`)
- Milvus vector database (`milvus`)
- ML inference service (`ml-service`)
- Internal ML load balancer (`ml-service-lb`)
- Drift monitor worker (`ml-drift-monitor`)

Start and wait for health:

```bash
make up
make health
```

### 2) Health Verification Commands

```bash
# ML service readiness + model state
curl -s http://localhost:8000/health

# Redis availability
docker compose exec redis redis-cli ping

# Drift report row count
curl -s "http://localhost:15011/?user=default&password=changeme&default_format=JSON" \
    -d "SELECT count() AS drift_rows FROM telemetry.ml_drift_reports"
```

### 3) Operating the Online Feature Store

Primary knobs (set in `.env`):
- `FEATURE_STORE_TTL_SEC` (default `7200`) — rolling context horizon in seconds
- `FEATURE_STORE_HISTORY_SIZE` (default `48`) — max retained windows per key

Guidance:
- Increase `FEATURE_STORE_TTL_SEC` if long-tail incidents need longer memory.
- Decrease `FEATURE_STORE_HISTORY_SIZE` if Redis memory pressure grows.

### 4) Shadow Evaluation Metrics

The shadow evaluator joins model predictions to later observed outcomes and stores confusion-matrix events.

Useful queries:

```sql
-- Recent precision/recall by service
SELECT
    eval_minute,
    tenant_id,
    service_name,
    precision,
    recall,
    accuracy,
    total_events
FROM telemetry.ml_shadow_metrics_15m
WHERE eval_minute > now() - INTERVAL 2 HOUR
ORDER BY eval_minute DESC, service_name
LIMIT 200;
```

```sql
-- Aggregate quality over last 24h
SELECT
    tenant_id,
    service_name,
    sum(tp) AS tp,
    sum(fp) AS fp,
    sum(fn) AS fn,
    if(sum(tp)+sum(fp)>0, sum(tp)/(sum(tp)+sum(fp)), 0) AS precision,
    if(sum(tp)+sum(fn)>0, sum(tp)/(sum(tp)+sum(fn)), 0) AS recall
FROM telemetry.ml_shadow_eval_events
WHERE eval_minute > now() - INTERVAL 24 HOUR
GROUP BY tenant_id, service_name
ORDER BY recall ASC, precision ASC;
```

### 5) Drift Monitoring

Drift monitor execution is periodic and controlled by:
- `DRIFT_CHECK_INTERVAL_SEC` (default `300`)
- `DRIFT_BASELINE_HOURS` (default `24`)
- `DRIFT_CURRENT_MINUTES` (default `30`)
- `DRIFT_MIN_ROWS` (default `200`)

Inspect latest drift status:

```sql
SELECT
    observed_at,
    drift_detected,
    drift_score,
    drifted_columns,
    total_columns
FROM telemetry.ml_drift_reports
ORDER BY observed_at DESC
LIMIT 20;
```

### 6) Model Retraining & Inspection

```bash
# Trigger retraining from ClickHouse (fallback: synthetic)
curl -X POST http://localhost:8000/train

# Inspect active model metadata
curl -s http://localhost:8000/model-info
```

### 7) Fast Troubleshooting

- If `/health` reports `models_loaded=false`: trigger `POST /train` and check `ml-service` logs.
- If feature store backend is `memory` (in `/health`): Redis is unavailable; check `redis` container and network.
- If `ml_drift_reports` stays empty: increase traffic, lower `DRIFT_MIN_ROWS`, and verify `ml-drift-monitor` logs.
- If shadow metrics are sparse: verify `ml-predictions` ingestion and 15-minute alignment window.

## Key Ports

| Service | Port | URL |
|---------|------|-----|
| Envoy (ingress) | 15001 | `http://localhost:15001` |
| Envoy Admin | 15002 | `http://localhost:15002` |
| Vector Aggregator API | 15003 | `http://localhost:15003` |
| Vector OTLP gRPC | 15004 | `localhost:15004` |
| Vector HTTP ingest | 15005 | `http://localhost:15005` |
| Redpanda Kafka | 15006 | `localhost:15006` |
| Redpanda Pandaproxy | 15007 | `http://localhost:15007` |
| Redpanda Schema Registry | 15008 | `http://localhost:15008` |
| Redpanda Admin | 15009 | `http://localhost:15009` |
| Redpanda Console | 15010 | `http://localhost:15010` |
| ClickHouse HTTP | 15011 | `http://localhost:15011` |
| ClickHouse Native | 15012 | `localhost:15012` |
| Flink Web UI | 15013 | `http://localhost:15013` |
| Prometheus | 15014 | `http://localhost:15014` |
| Grafana | 15015 | `http://localhost:15015` |
| Alertmanager | 15016 | `http://localhost:15016` |

## Architecture Improvements Over Original Design

1. **VRL-based ML Feature Translation** — Feature extraction happens at the aggregator level via VRL transforms, reducing Flink CPU load and enabling faster routing decisions.

2. **Probabilistic Tail Sampling** — Non-anomalous metrics are sampled at 10% before reaching the hot path, significantly reducing Flink and Redpanda hot-topic load.

3. **Pre-computed RED Metrics MV** — A ClickHouse Materialized View pre-aggregates 1-minute RED metrics, ensuring Grafana dashboards never hit raw log tables (REQ-5.5).

4. **Bloom Filter Indexes** — trace_id and span_id have bloom filter indexes for sub-100ms point lookups (REQ-4.3).

5. **Structured Alert Side Output** — Flink emits typed `AlertEvent` objects to a dedicated `alerts-critical` topic, decoupling alert routing from ML feature generation.

6. **Health Check Script** — Single-command verification of all services for CI/CD integration.

7. **Separated Developer Portal** — The portal UI has been moved to its own top-level `portal/` directory with a standalone docker-compose that joins the ingestion network externally. This allows independent UI iteration without redeploying the pipeline.
