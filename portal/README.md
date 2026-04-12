# IDOP Developer Portal

> Single-page log viewer, alert hub, and dashboard portal for the Intelligence-Driven Observability Platform.

## Overview

The Developer Portal is a standalone frontend that provides:

- **Log Explorer** — Search and filter logs stored in ClickHouse
- **Alert Hub** — Live alerts from Alertmanager
- **Dashboard Embedding** — Grafana RED metrics, log explorer, and ingestion overview dashboards
- **Service Quick Links** — Direct links to Grafana, Prometheus, Flink, ClickHouse, Redpanda Console

It connects to the ingestion layer's Docker network as an external consumer — it does **not** participate in the data ingestion pipeline.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  Developer Portal (nginx:7000)                              │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐  │
│  │  index.html   │  │ /api/ch/     │  │ /api/alerts/     │  │
│  │  (SPA)        │  │ → ClickHouse │  │ → Alertmanager   │  │
│  └──────────────┘  └──────────────┘  └──────────────────┘  │
└────────────────────────────┬────────────────────────────────┘
                             │ external network
                ┌────────────┴────────────┐
                │ ingestion-layer network  │
                │  (ClickHouse, Grafana,   │
                │   Alertmanager, etc.)    │
                └─────────────────────────┘
```

## Prerequisites

The ingestion layer must be running first so the Docker network exists:

```bash
cd ../ingestion-layer
make up
```

## Quick Start

```bash
# Build and start
make up

# Check health
make health

# View logs
make logs

# Stop
make down
```

## Ports

| Service | Port | URL |
|---------|------|-----|
| Developer Portal | 7000 | `http://localhost:7000` |

## File Structure

```
portal/
├── docker-compose.yml   # Standalone compose (joins ingestion network)
├── Makefile             # Build/run shortcuts
├── Dockerfile           # nginx:alpine image
├── nginx.conf           # Static files + reverse proxy to ClickHouse/Alertmanager
└── index.html           # Single-page application
```
