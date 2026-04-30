# Standalone ML Pipeline

This stack runs the ML pipeline as an independent entity.

Services:
- `ml-service` (FastAPI)
- `ml-service-lb` (public endpoint)
- `redis` (feature cache)
- `milvus` + `etcd` + `minio` (vector storage)

## Start ML Pipeline

From repository root:

```bash
docker compose -f ml-pipeline/docker-compose.yml up -d --build
```

ML endpoint:
- `http://localhost:8000`

Health check:

```bash
curl -sf http://localhost:8000/health
```

## Connect Ingestion/Flink to External ML Endpoint

Set this in the shell or `.env` used by the root stack:

```bash
export ML_SERVICE_URL=http://host.docker.internal:8000
```

If ingestion and ML are on different servers, use the ML server IP/host:

```bash
export ML_SERVICE_URL=http://<ml-server-ip>:8000
```

Then start ingestion stack (without bundled ML profile):

```bash
docker compose up -d
```

The Flink ML enrichment job will call `${ML_SERVICE_URL}/predict`.

## Optional: Run Bundled ML Inside Root/Ingestion Compose

If you want ML in the same compose project, start with profile `bundled-ml`:

```bash
docker compose --profile bundled-ml up -d
```
