# Full Architecture and File-by-File Description

This document describes the architecture and purpose of each file and directory in the repository. It aims to be exhaustive for top-level items and prescriptive for the structure inside major subdirectories. Use this as a living reference when navigating, extending, or integrating components.

> NOTE: file and directory names are workspace-relative. If something here seems out-of-date, regenerate by inspecting the current tree and file contents.

---

## High-level architecture overview

- **Purpose**: This repository implements a Collection Layer for internet logs and telemetry, with ingestion, demo apps, pipelines, and integration artifacts. It ties together ingestion components (collectors, envoys, agents), processing (Flink, vector aggregators), storage (ClickHouse, MongoDB, MySQL, Postgres), and demos showing integration with downstream services.
- **Primary concerns**: ingestion reliability, data transformation, storage compatibility, demo reproducibility, and automated setup via Docker Compose and scripts.
- **Main technologies (inferred from files)**: Docker Compose, Python, Node.js, Rust (for collector), Flink, ClickHouse, Redpanda or Kafka replacements, Vector pipeline, OpenTelemetry, nginx/envoy, and assorted demo databases (MongoDB, MySQL, Postgres, Redis).

---

## Top-level files

- **dataflow.md**: Architecture diagram and dataflow explanation. Contains high-level sequence of events for data ingestion through collection, transformation, aggregation, and storage. Importance: primary reference for system architects and integrators verifying the pipeline stages.

- **docker-compose.yml**: Root Docker Compose orchestration that likely stands up a representative local stack (ingestors, brokers, databases, frontends). Importance: reproducible environment for integration and local testing. Check service definitions for versions, volumes, network topology, and environment variables mapping to `env` files.

- **INTEGRATION_GUIDE.md**: Step-by-step integration instructions for external systems to send logs or telemetry into the collection layer. Importance: required for third-party integrators and ops teams to connect their sources.

- **INTERNET_LOG_COLLECTION_SETUP.md**: Specific instructions and prerequisites for setting up internet log collection (e.g., enabling packet capture, configuring agents, TLS certs, firewall rules). Importance: operational onboarding and secure setup guidance.

- **Makefile**: High-level automation shortcuts for common tasks (builds, tests, docker compose orchestration). Importance: convenience and reproducibility for developers; inspect targets like `up`, `build`, `test`, and `clean`.

- **mock_legacy_server.py**: Python-based mock server that simulates a legacy system sending logs. Importance: used by demos and integration tests to provide predictable input; useful when validating ingestion correctness and transformation pipelines.

- **README.md**: Project overview, goals, quickstart instructions, and references to demos and subprojects. Importance: first-contact document for any developer or operator.

- **server.py**: A Python server used either as a simple ingestion endpoint or demo application. Importance: likely receives HTTP logs/requests to demonstrate ingestion—check for routes, ports, and integrations with other subsystems.

- **setup-internet-logs.sh**: Shell script automating environment setup for internet log ingestion (e.g., installing dependencies, creating certs, configuring network). Importance: reduces manual steps for reproducing the environment.

- **SRS.tex**: Software Requirements Specification in LaTeX. Importance: formal project requirements, acceptance criteria, and traceability—used for documentation, deliverables, or academic evaluation.

- **usage.md**: Usage patterns and run instructions for maintainers and users. Importance: complements README with usage examples, CLI flags, or operational notes.

---

## Top-level directories (overview, then file details where relevant)

The repository is organized into logical areas. Below each directory, I list the key files and their role. For large demo directories, I summarize typical file purposes and call out files that are especially important.

- **demos/**: Collection of demonstration projects to illustrate integration with the collection layer. Each sub-demo is generally self-contained with its own docker-compose, sample app, and README.

  - **DEMO_INTEGRATION_GUIDE.md**: Demo-specific integration steps and notes.
  - **QUICK_REFERENCE.md**: Quick startup commands for demos.

  Subfolders (each contains their own `docker-compose.yml` and sample code):

  - **button-demo-app/**
    - `docker-compose.yml`: Orchestrates a tiny front-end demo and backend used to send logs to the collection layer.
    - `index.html`, `package.json`, `server.js`, `vite.config.js`, `src/`: Frontend and dev server. Importance: shows client-side logging and telemetry; useful for browser-origin logs.

  - **els-demo/**
    - `app.js`, `docker-compose.yml`: Another demo application; may demonstrate ElasticSearch or event logging specifics (ELS acronym inference). Importance: demonstrates ingestion from a Node app.

  - **kafka-demo/**
    - `app.js`, `docker-compose.yml`: Shows how producer/consumer patterns interact with messaging in the collection layer (likely uses Redpanda or Kafka for transport). Importance: validates streaming ingestion.

  - **mongodb-button-demo-app/** and **mongodb-demo/**
    - These demos show writing processed data or logs into MongoDB and reading them back. They include Docker Compose files, server code, and frontends. Importance: verifies data model compatibility and downstream storage access.

  - **mysql-demo/**, **postgres-demo/**
    - `app.js` or `app.py`, `docker-compose.yml`, `Dockerfile`: demos showing relational sink integrations (MySQL/Postgres). Importance: demonstrates structured storage or metrics ingestion.

  - **ngnix-demo/**
    - `docker-compose.yml`, `NGINX_LOG_COLLECTION.md`, `nginx.conf`, `README.md`: Focuses on ingesting NGINX logs via the collection layer. Importance: shows log-format specifics, parsing rules, and sample envoy/nginx integration.

  - **nodejs-demo/**, **redis/**, **otel-demo/**
    - Node demo apps and OpenTelemetry collector configuration. Importance: demonstrates OTLP pipeline, instrumentation, and exporter configs.

- **frontend/**: A Next.js or similar frontend that probably demonstrates a UI for viewing ingestion status or demo dashboards.

  - `components.json`, `docker-compose.yml`, `Dockerfile`: Build and orchestration assets.
  - `middleware.ts`, `next.config.mjs`, `package.json`: Next.js configuration and middleware hooks for logging/instrumentation.
  - `app/`, `components/`, `hooks/`, `public/`, `styles/`: Typical front-end application structure providing pages, UI components, and styling.

  Importance: provides a production-like UI to drive demo scenarios and visualize collected logs or metrics.

- **ingestion-layer/**: Core ingestion layer components and orchestration.

  - `docker-compose.yml`, `Makefile`, `README_INTERNET_INGESTION.md`, `README.md`: Bootstrapping instructions and compose files to run the ingestion services.
  - **clickhouse/**: Configuration/scripts for ClickHouse sink or OLAP store.
  - **envoy/**: Envoy proxy config and filters used to route or filter incoming logs/telemetry.
  - **flink/**: Apache Flink jobs and deployment descriptors for stream processing and transformation.
  - **monitoring/**: Observability stack (Prometheus, Grafana, alerts) or example dashboards.
  - **redpanda/**: Redpanda (Kafka-compatible) cluster configs for message brokering.
  - **scripts/**: Helper scripts to prepare or manage ingestion services (certs, schema migrations, monitoring setup).
  - **tests/**: Integration tests for the ingestion layer verifying end-to-end flow.
  - **vector-aggregator/**: Components that run vector-based aggregation (e.g., embeddings aggregation or vector-store-related tasks).

  Importance: This is the heart of the system—contains production-ready components for capturing, buffering, transforming, and persisting logs/telemetry. Developers will spend most of their time here when adding new input adapters or output sinks.

- **log-collector/**: Rust crate (evidenced by `Cargo.toml`) providing a performant collector for logs.

  - `Cargo.toml`: Rust manifest declaring dependencies and build targets.
  - `src/`: Rust source code implementing the collector, including components for parsing, batching, encryption/TLS, and forwarding to brokers.
  - `target/`: Build artifacts (ignore in git). Importance: core high-performance collector used in production deployments.

- **ml-pipeline/**: Machine learning pipeline components and microservice.

  - `docker-compose.yml`, `README.md`, `ml-service/`: Microservice that may perform feature extraction or model inference on ingested data.

  Importance: demonstrates how the ingested logs can be used for ML tasks—an important showcase for downstream analytics.

- **portal/**: Static site or small web app packaged via Docker.

  - `docker-compose.yml`, `Dockerfile`, `index.html`, `nginx.conf`, `Makefile`, `README.md`: Presents an operator portal or status dashboard.

- **scripts/**: Automation and test helpers.

  - `generate-e2e-data.py`: Script to synthesize logs for end-to-end tests.
  - `replay_realworld_logs_e2e.py`: Replayer that replays recorded logs into the ingestion pipeline for testing.
  - `test_e2e_full.py`: E2E test harness orchestrating integration tests across compose services.

  Importance: used to validate the whole system and reproduce scenarios.

- **vector-pipeline/**: Vector pipeline orchestration, cert generation, and stress testing utilities.

  - `vector.toml`: Vector agent configuration used to collect and forward logs.
  - `generate-certs.sh`, `start-agent.sh`, `chaos_test.sh`, `stress_test.py`: Scripts to set up TLS and exercise pipeline under load.

  Importance: demonstrates reliability and security practices for high-throughput data streams.

---

## File-by-file important notes and architecture decisions (practical guidance)

This section consolidates guidance about what to look for in each file when debugging, extending, or deploying.

- Inspect `docker-compose.yml` (root) for these items:
  - **Network topology**: Look at `networks:` definitions to ensure services share or isolate networks as intended.
  - **Volumes**: Persistent storage mapping for ClickHouse, databases, or message brokers.
  - **Depends_on & healthcheck**: Service startup order and health probes help graceful boot and test readiness.

- `ingestion-layer/docker-compose.yml` (if present) often separates core ingestion tooling from demos—use it for production-like local stacks.

- `ingestion-layer/flink/` contains user-defined functions (UDFs) and job graphs—update them when adding new stream transformations or schema changes.

- `ingestion-layer/envoy/`:
  - Look for listener filters and routes that may implement initial parsing, request limiting, TLS termination, and forwarding to local collectors or brokers.

- `log-collector/` (Rust) design notes:
  - Check `src/main.rs` (or equivalent) for configuration loading, argument parsing, and main loop.
  - Worker modules may implement parsing strategies (regex, JSON parsing), batching flush policies, and backpressure handling.
  - Pay attention to `Cargo.toml` features toggles (e.g., TLS, compression) which affect binary size and behavior.

- Demo apps (Node/Python) generally show how to instrument vs. how to push raw logs:
  - `otel-demo/` exposes sample OpenTelemetry exporter configs—use it to test OTLP ingestion.
  - `ngnix-demo` maps NGINX access log formats; check `nginx.conf` for log_format details used by parsing pipelines.

- `mock_legacy_server.py` and `server.py` are great starting points for unit/integration testing. They often include toggles to switch between formats (JSON vs plain text) and ports used by docker-compose.

- Test orchestration:
  - `scripts/test_e2e_full.py` ties together service startup (probably via docker-compose), data generation (generate-e2e-data.py), and assertions. Use it as the canonical E2E test runner.

- Security and certs:
  - `generate-certs.sh` scripts create self-signed certs. For production, replace with CA-signed certificates and secrets management.

---

## How components interact (sequence)

1. **Clients / demo apps** (browser, Node/Python apps, NGINX) emit logs and telemetry.
2. **Edge proxies / Envoy / Vector / Agents** receive and optionally transform logs (format standardization, initial filtering).
3. **Collectors (Rust log-collector / OTLP collectors / Vector)** batch, compress, and forward to message brokers.
4. **Message brokers** buffer streams and provide durable transport between producers and processors.
5. **Stream processors (Flink / custom jobs)** consume messages, apply transformations, enrichments, and route to appropriate sinks (ClickHouse, MongoDB, relational DBs, ML pipelines, vector aggregators).
6. **Sinks** persist processed data and make it available to dashboards, ML pipelines, or downstream systems.
7. **Monitoring / Observability**: Prometheus/Grafana and logging for service health and processing metrics.

---

## Recommendations for contributors

- When adding a new input adapter (new source), follow these steps:
  1. Add a demo under `demos/` to exercise the source.
  2. Update `ingestion-layer/envoy/` or `vector` configuration to accept the new payload format.
  3. Add parsing and enrichment logic in `log-collector/` or the Flink job as appropriate.
  4. Add an entry to `dataflow.md` and `INTEGRATION_GUIDE.md` to document the new flow.

- When adding a new sink:
  1. Add configuration and a small demo that validates schema compatibility.
  2. Add transformation code to ensure data types and timestamps are consistent.

- For tests and CI: prefer `scripts/generate-e2e-data.py` to produce deterministic datasets, and integrate `test_e2e_full.py` into CI pipelines.

---

## Gaps and pointers for further inspection

- This document intentionally summarizes based on file tree. For exact implementation details (function and class-level behavior), inspect the following files directly:
  - [log-collector/src/](log-collector/src)
  - [ingestion-layer/flink/](ingestion-layer/flink)
  - [ingestion-layer/envoy/](ingestion-layer/envoy)
  - Demo entrypoints under `demos/*/server.js` or `demos/*/app.py` for runtime behavior

- If you want, I can produce a second-pass, programmatic inventory that reads each source file and extracts export lists, public interfaces, and TODOs.

---

## Appendix: Quick reference links

- Project root compose: [docker-compose.yml](docker-compose.yml)
- Ingestion docs: [ingestion-layer/README_INTERNET_INGESTION.md](ingestion-layer/README_INTERNET_INGESTION.md)
- Log collector crate: [log-collector/Cargo.toml](log-collector/Cargo.toml)
- E2E data generator: [scripts/generate-e2e-data.py](scripts/generate-e2e-data.py)

---

End of document.
