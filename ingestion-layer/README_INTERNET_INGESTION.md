# Internet Log Ingestion Guide (TLS/mTLS)

This guide describes how to securely send logs over the internet from your edge collector to the ingestion pipeline in this repository.

## Goal

Expose only Envoy as the public ingestion endpoint and protect traffic with TLS (or mTLS), while keeping internal systems private.

## VM Fleet Use Case (Logs + Power State)

Your use case is a standard fleet-observability pattern:

- Many VMs run a lightweight collector (Vector).
- Each VM sends logs to this ingestion layer over HTTPS/mTLS.
- Each VM also sends a periodic heartbeat event.
- If heartbeat from a VM is missing for a threshold window, mark VM as likely OFF/unreachable.

Important distinction:

- You cannot directly read "powered off" from inside a powered-off VM.
- Operationally, "powered off/unreachable" is inferred from missing heartbeats plus failed network probes.

## Current Baseline in This Repo

- Collector sink: `rust-cli/g17/vector.toml` (`[sinks.http_0]`)
- Ingestion entrypoint: `ingestion-layer/envoy/envoy.yaml`
- Ingestion receiver: `ingestion-layer/vector-aggregator/vector.yaml` (`http_json` source on `15005`)
- Compose wiring: `ingestion-layer/docker-compose.yml`

## Recommended Production Topology

```text
Collector (internet) -> Envoy (public 443, TLS/mTLS) -> Vector Aggregator (private) -> Redpanda -> ClickHouse/Flink
```

## Step 1: Prepare Certificates

### Option A: TLS only

Create and install a server certificate for Envoy:

- `server.crt`
- `server.key`
- `ca.crt` (CA used by collectors to verify Envoy)

### Option B: mTLS (recommended)

In addition to server certs, issue client certs per collector:

- `collector-1.crt`
- `collector-1.key`

Keep keys private and rotate certs periodically.

## Step 2: Enable TLS/mTLS on Envoy

Edit `ingestion-layer/envoy/envoy.yaml` listener (`ingestion_listener`) and add a TLS transport socket in the filter chain.

Example (mTLS):

```yaml
transport_socket:
  name: envoy.transport_sockets.tls
  typed_config:
    "@type": type.googleapis.com/envoy.extensions.transport_sockets.tls.v3.DownstreamTlsContext
    require_client_certificate: true
    common_tls_context:
      tls_certificates:
        - certificate_chain:
            filename: /etc/envoy/certs/server.crt
          private_key:
            filename: /etc/envoy/certs/server.key
      validation_context:
        trusted_ca:
          filename: /etc/envoy/certs/ca.crt
```

If you want TLS-only, set:

- `require_client_certificate: false`

## Step 3: Mount Certs and Expose Public Port

In `ingestion-layer/docker-compose.yml`, update the `envoy` service:

- Mount cert directory:

```yaml
volumes:
  - ./certs:/etc/envoy/certs:ro
```

- Expose HTTPS port:

```yaml
ports:
  - "443:15001"
  - "${ENVOY_ADMIN_PORT:-15002}:${ENVOY_ADMIN_PORT:-15002}"
```

Notes:

- In cloud/VPS deployments, you can keep Envoy internal and terminate TLS at an external load balancer instead.
- Never expose admin port `15002` to the public internet in production.

## Step 4: Point Collector to HTTPS Endpoint

Edit `rust-cli/g17/vector.toml` sink `[sinks.http_0]`.

Change:

```toml
uri = "http://host.docker.internal:15005"
```

To:

```toml
uri = "https://your-public-domain-or-ip"
```

Add TLS settings:

```toml
[sinks.http_0.tls]
ca_file = "/etc/vector/certs/ca.crt"
crt_file = "/etc/vector/certs/collector-1.crt"
key_file = "/etc/vector/certs/collector-1.key"
verify_certificate = true
verify_hostname = true
```

Also mount certs in the collector container (or host runtime path), for example:

```yaml
volumes:
  - ./certs:/etc/vector/certs:ro
```

### Add VM Identity and Heartbeat at Collector

On each VM collector config (`rust-cli/g17/vector.toml` style), add:

1. Stable VM identity fields (`vm_id`, `hostname`, `environment`).
2. A heartbeat source/event every N seconds.

Example heartbeat event using an exec source (simple and explicit):

```toml
[sources.vm_heartbeat]
type = "exec"
mode = "scheduled"
command = ["/bin/sh", "-lc", "echo '{\"event_type\":\"vm_heartbeat\",\"status\":\"up\"}'"]
scheduled.exec_interval_secs = 30
decoding.codec = "json"

[transforms.add_vm_identity]
type = "remap"
inputs = ["vm_heartbeat", "t2_masking"]
source = '''
.vm_id = get_env_var("VM_ID") ?? "unknown-vm"
.host_name = get_hostname!()
.environment = get_env_var("VM_ENV") ?? "prod"
.collector_ts = to_unix_timestamp(now())
'''
```

Then point your sink inputs to `add_vm_identity` so both logs and heartbeat include VM metadata.

## Step 5: Keep Internal Services Private

Do not expose these services publicly:

- Redpanda Kafka/Admin/Schema Registry
- ClickHouse
- Flink
- Vector internal API

Only the ingestion endpoint (Envoy) should be internet-facing.

## Step 6: Add Ingress Protection

At Envoy or cloud LB level:

- IP allowlist for known collector networks
- Rate limiting
- Request size limits
- Connection limits
- WAF/rules for abuse prevention

## Step 7: Validate End-to-End

1. TLS handshake test from collector host.
2. mTLS test with valid client cert (should succeed).
3. Negative test with invalid/missing cert (should fail).
4. Confirm ingestion in Vector Aggregator logs.
5. Confirm topic delivery to Redpanda (`telemetry-hot`, `telemetry-cold`, `telemetry-dlq`).
6. Confirm heartbeat events are arriving per VM every 30s.

## Step 8: Detect VM Up/Down State

Use both signals for reliability:

1. Heartbeat freshness (primary)
2. Optional active probe (secondary), such as ping/SSH/TCP via monitoring stack

Recommended rule:

- VM is `UP` if heartbeat seen within last 90 seconds.
- VM is `DOWN/UNREACHABLE` if no heartbeat for > 90 seconds.

Where to evaluate this in your stack:

- Fast path: Flink job computes stale-heartbeat events into `alerts-critical`.
- Analytics path: ClickHouse query checks latest heartbeat per `vm_id`.
- Monitoring path: Prometheus alert for absent heartbeat metric/log-derived metric.

Example ClickHouse-style status logic (conceptual):

```sql
SELECT
  vm_id,
  max(event_time) AS last_seen,
  if(last_seen < now() - INTERVAL 90 SECOND, 'DOWN_OR_UNREACHABLE', 'UP') AS vm_state
FROM telemetry.logs
WHERE event_type = 'vm_heartbeat'
GROUP BY vm_id;
```

## Step 9: Recommended VM Agent Footprint

Per VM:

- Vector collector (logs + heartbeat)
- Optional node exporter (CPU/memory/disk and host up metric)
- Local buffering enabled (already supported by Vector sink buffers)

Central ingestion:

- Envoy public endpoint with TLS/mTLS
- Vector aggregator for validation/routing
- Redpanda + Flink + ClickHouse + Grafana for stream, alerting, and dashboarding

## Rust CLI Support (Auto-Generate This)

The `rust-cli/g17` generator now supports this VM fleet pattern directly.

Set these fields in `rust-cli/g17/g17.yaml`, then run `g17 generate`:

```yaml
sinks:
  - endpoint: https://your-public-domain-or-ip
    protocol: http
    tls:
      enabled: true
      verify_certificate: true
      ca_file: /etc/vector/certs/ca.crt
      crt_file: /etc/vector/certs/client.crt
      key_file: /etc/vector/certs/client.key

vm_monitoring:
  enabled: true
  heartbeat_interval_secs: 30
  vm_id_env_var: VM_ID
  vm_id_default: unknown-vm
  environment_env_var: VM_ENV
  environment_default: prod
```

Generated outputs include:

- Heartbeat source (`vm_heartbeat`) in `vector.toml`
- VM metadata enrichment transform (`vm_id`, `environment`, `host_name`)
- TLS block for HTTP sink when enabled
- Auto-mounted certs volume in generated `docker-compose.yml` when TLS is enabled
- `VM_ID` and `VM_ENV` defaults in generated `.env`

## Suggested Dashboard Panels (Grafana)

- Fleet summary: total VMs, up, down, unknown
- VM last heartbeat age (seconds)
- Down VM table: `vm_id`, `last_seen`, `environment`
- Log volume per VM (last 5m)
- Error rate per VM/service

## Optional: Add Application Auth Layer

You can combine mTLS with app-level auth for defense in depth:

- Static API key in header
- JWT validation at Envoy
- Tenant ID header checks

## Rollout Strategy

1. Stand up TLS endpoint in parallel with current HTTP path.
2. Move one collector first (canary).
3. Observe error rate/retry behavior.
4. Validate heartbeat freshness and down-detection for canary VM.
5. Move all collectors.
6. Disable legacy plain HTTP ingestion path.

## Troubleshooting

- TLS handshake failures:
  - Confirm CA trust, cert CN/SAN, expiry, and key pairing.
- Collector retries/spikes:
  - Increase sink timeout/backoff and inspect Envoy access logs.
- No events at Vector:
  - Verify Envoy route sends traffic to `vector_aggregator_http` cluster.
- Hostname verification errors:
  - Ensure collector uses a URL matching server cert SAN.

## Security Checklist

- TLS enabled
- mTLS enabled (recommended)
- Cert rotation policy defined
- Only Envoy public
- Admin endpoints private
- IP/rate limits enabled
- Monitoring + alerts for 4xx/5xx and TLS errors

---

If needed, this can be extended with exact per-file patches for:

- `ingestion-layer/envoy/envoy.yaml`
- `ingestion-layer/docker-compose.yml`
- `rust-cli/g17/vector.toml`
