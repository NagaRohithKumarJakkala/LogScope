# Integration Tests: Edge Agent + Ingestion Layer

End-to-end tests that run both the **Vector Edge Agent** (data acquiring layer) and the **Ingestion Layer** (aggregator → Redpanda → ClickHouse → Flink) as a single combined stack.

## Architecture

```
┌───────────────────────────────────────────────────────────────────┐
│                      integration-net (Docker)                     │
│                                                                   │
│  ┌─────────────┐         TCP:9000          ┌──────────────────┐  │
│  │ Vector Edge  │ ──── JSON lines ───────→ │ Vector Aggregator │  │
│  │ Agent        │    (alias: dummy-lb)      │ (edge_tcp source) │  │
│  │ :4317 (OTLP) │                           │ :4317 :8687       │  │
│  │ :9001 (TCP)  │                           └────────┬─────────┘  │
│  └──────┬───────┘                                    │            │
│         │                                  ┌─────────▼─────────┐  │
│  ┌──────▼───────┐                          │    Redpanda       │  │
│  │ Legacy Server │                          │ telemetry-hot     │  │
│  │ :8080         │                          │ telemetry-cold    │  │
│  └───────────────┘                          │ telemetry-dlq     │  │
│                                             └──┬──────────┬────┘  │
│                                                │          │       │
│                                    ┌───────────▼┐   ┌─────▼─────┐│
│                                    │ ClickHouse  │   │   Flink   ││
│                                    │ (cold path) │   │ (hot path)││
│                                    │ :8123       │   │ :8081     ││
│                                    └─────────────┘   └───────────┘│
└───────────────────────────────────────────────────────────────────┘
```

### Key Design

The edge agent's `sinks.upstream` sends TCP JSON to `dummy-lb:9000`. In the integration compose, the **Vector Aggregator** is network-aliased as `dummy-lb` and has an extra `edge_tcp` socket source on port 9000. This means:

- **Zero changes** to the edge agent's `vector.toml`
- **One added source** in the aggregator's config (`vector-aggregator-integration.yaml`)
- Both stacks operate on the same Docker network

## Quick Start

```bash
cd integration

# 1. Install Python test dependencies
make install-deps

# 2. Build and start the full stack
make up

# 3. Check all services are healthy
make health

# 4. Run all integration tests
make test
```

## Make Targets

| Target | Description |
|---|---|
| `make up` | Build and start the full combined stack |
| `make up-demo` | Start with OTel demo traffic generator |
| `make down` | Stop all services |
| `make health` | Check health of every service |
| `make test` | Run ALL integration tests |
| `make test-routing` | Test edge→ingestion routing (hot/cold/dlq) |
| `make test-schema` | Test PII masking & schema integrity |
| `make test-e2e` | Test full pipeline health & performance |
| `make test-quick` | Quick smoke test (health + 1 routing) |
| `make logs` | Tail logs from all services |
| `make logs-edge` | Tail edge agent logs only |
| `make logs-agg` | Tail aggregator logs only |
| `make clean` | Remove volumes and data |

## Test Suite

### `test_edge_to_ingestion.py` — Routing Tests
- Direct aggregator HTTP → cold topic (baseline sanity)
- Edge TCP → aggregator → cold topic
- CRITICAL events → hot topic
- Security events → hot topic
- Invalid events (bad trace_id) → DLQ
- Mixed batch routing (3 cold + 2 hot + 1 dlq)
- Legacy TCP ingestion through full pipeline

### `test_pii_and_schema.py` — Schema & PII Tests
- Email in body reaches Kafka
- Credit card in body reaches Kafka
- All Universal Schema fields preserved after aggregator
- Aggregator enrichment fields (ml_features, is_anomalous) added
- Severity preserved through pipeline
- trace_id preserved through pipeline
- Event lands in ClickHouse cold storage
- ClickHouse table has all required columns

### `test_full_pipeline.py` — Health & Performance Tests
- All services healthy (edge, aggregator, envoy, redpanda, clickhouse, flink)
- All 5 Kafka topics exist
- Flink job running
- 100 sequential events >95% acceptance
- 50 concurrent events >90% acceptance
- 200-event burst with <5% loss
- ML feature extraction: GC pause detection
- ML feature extraction: Exception detection

## Troubleshooting

**Tests skip with "service not reachable":**
```bash
make health       # Identify which service is down
make logs         # Check container logs for errors
make restart      # Restart the full stack
```

**Edge agent can't connect to aggregator (TCP:9000):**
```bash
docker compose logs vector-edge 2>&1 | grep -i "upstream\|dummy-lb\|connect"
docker compose logs vector-aggregator 2>&1 | grep -i "edge_tcp\|9000"
```

**Events not reaching Kafka:**
```bash
# Check aggregator routing
docker compose logs vector-aggregator 2>&1 | grep -i "error\|warn\|route"
# Check Redpanda topics via console UI
open http://localhost:8080
```

**ClickHouse tests timing out:**
The Kafka→MV→MergeTree path has inherent latency. Tests allow up to 40s. If consistently failing, check:
```bash
docker compose exec clickhouse clickhouse-client --query "SELECT count() FROM telemetry.logs"
docker compose logs clickhouse 2>&1 | tail -20
```
