# Internet Log Collection Setup Guide

## Overview

This guide explains how to configure your log collection system for **internet-based** log transmission using TLS/mTLS encryption.

## Architecture

```
Remote Collector (Any VM/Machine)
    ↓ HTTPS with mTLS
Envoy Load Balancer (Port 443)
    ↓
Vector Aggregator (Internal, Port 8687)
    ↓
Redpanda → ClickHouse/Flink
```

## Prerequisites

✅ **Already Completed:**
- TLS/mTLS certificates generated in `ingestion-layer/certs/`
  - `ca.crt` - Certificate Authority
  - `server.crt`, `server.key` - Envoy server certificates
  - `client.crt`, `client.key` - Collector client certificates
- Envoy configured with TLS/mTLS in `ingestion-layer/envoy/envoy.yaml`
- Docker Compose updated to mount certificates

## Step 1: Deploy the Ingestion Layer

From the ingestion-layer directory:

```bash
cd ingestion-layer/
docker compose up -d
```

This starts:
- **Envoy** on HTTPS port 443 (mapped from internal port 10000)
- **Vector Aggregator** with HTTP receiver
- **Redpanda** message broker

### Verify Deployment

```bash
# Check Envoy is listening
docker logs idop-envoy

# Check Vector is healthy
docker logs idop-vector-aggregator
```

## Step 2: Configure Remote Collector

On any **remote machine** where you want to collect logs, configure Vector with these settings:

### Option A: Docker Container (Recommended)

Create a `vector-collector-config.toml`:

```toml
[sinks.http_remote]
type = "http"
inputs = ["my_logs_source"]
uri = "https://<YOUR_SERVER_IP>:443"
method = "post"
encoding.codec = "json"

# TLS/mTLS Configuration
[sinks.http_remote.tls]
enabled = true
verify_certificate = true
ca_file = "/etc/vector/certs/ca.crt"           # Verify Envoy
crt_file = "/etc/vector/certs/client.crt"      # Collector certificate
key_file = "/etc/vector/certs/client.key"      # Collector key

[sinks.http_remote.buffer]
type = "disk"
max_size = 314572800
when_full = "block"

[sinks.http_remote.batch]
max_events = 50
timeout_secs = 1

[sinks.http_remote.request]
in_flight_limit = 5
retry_attempts = 10
retry_initial_backoff_secs = 1
retry_max_duration_secs = 60
timeout_secs = 3
```

**Copy certificates to remote machine:**

```bash
# On the ingestion layer machine
scp ingestion-layer/certs/ca.crt user@remote-machine:/path/to/certs/
scp ingestion-layer/certs/client.crt user@remote-machine:/path/to/certs/
scp ingestion-layer/certs/client.key user@remote-machine:/path/to/certs/

# Update file permissions on remote
chmod 600 /path/to/certs/client.key
chmod 644 /path/to/certs/ca.crt /path/to/certs/client.crt
```

**Start Vector with Docker:**

```bash
docker run -d \
  --name vector-collector \
  -v /path/to/vector-collector-config.toml:/etc/vector/vector.toml:ro \
  -v /path/to/certs:/etc/vector/certs:ro \
  timberio/vector:latest \
  --config /etc/vector/vector.toml
```

### Option B: Native Installation

1. Install Vector on the remote machine
2. Copy certificates to `/etc/vector/certs/`
3. Update `/etc/vector/vector.toml` with the configuration above
4. Restart Vector: `systemctl restart vector`

## Step 3: Configure Log Source

Add a log source to your Vector configuration. Examples:

### From Files

```toml
[sources.syslog_files]
type = "file"
include = ["/var/log/syslog", "/var/log/auth.log"]
start_at_beginning = false
```

### From TCP Socket

```toml
[sources.tcp_logs]
type = "socket"
mode = "tcp"
address = "0.0.0.0:9001"
```

### From OTLP

```toml
[sources.otlp_logs]
type = "opentelemetry"
grpc_address = "0.0.0.0:4317"
```

## Step 4: Verify Connectivity

### Test from Remote Machine

```bash
# Check if port 443 is reachable
curl -v https://<YOUR_SERVER_IP>:443 \
  --cacert ingestion-layer/certs/ca.crt \
  --cert ingestion-layer/certs/client.crt \
  --key ingestion-layer/certs/client.key
```

Expected: Connection established (may get 404 on default route, but connection successful = good sign)

### Check Ingestion Layer Logs

```bash
# View Envoy access logs
docker logs idop-envoy

# View Vector aggregator logs
docker logs idop-vector-aggregator

# Check Redpanda topics
docker exec idop-redpanda rpk topic list
```

## Step 5: Troubleshooting

### Issue: Certificate Verification Failed

**Solution:**
- Ensure `ca.crt` on remote machine matches the CA used to sign `server.crt`
- Verify certificate paths in Vector config
- Check certificate expiry: `openssl x509 -in ca.crt -text -noout`

### Issue: Connection Refused

**Solution:**
- Verify Envoy is running: `docker ps | grep envoy`
- Check firewall allows port 443 to the server
- Verify port mapping in docker-compose.yml
- Check `ENVOY_LISTEN_PORT` environment variable

### Issue: mTLS Handshake Fails

**Solution:**
- Ensure client certificate is signed by the same CA as server
- Verify certificate files have correct permissions (600 for keys)
- Check Vector logs: `docker logs vector-collector`

### Issue: Logs Not Appearing in ClickHouse

**Solution:**
```bash
# Check Redpanda has messages
docker exec idop-redpanda rpk topic consume logs

# Check Vector aggregator is processing
docker exec idop-vector-aggregator tail -f /var/log/vector.log

# Verify ClickHouse
docker exec idop-clickhouse clickhouse-client -q "SELECT COUNT(*) FROM logs"
```

## Certificate Rotation

To rotate certificates every 365 days:

```bash
cd ingestion-layer/certs

# Generate new certificates (same commands as initial setup)
openssl genrsa -out server.key 2048
openssl req -new -key server.key -out server.csr -subj "/CN=envoy"
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 365

# Restart Envoy to pick up new certs
docker compose restart envoy
```

## Production Recommendations

1. **Separate CAs**: Use different CAs for different environments (dev, staging, prod)
2. **Hostname Verification**: Add `CN=your-domain.com` to server certificate
3. **Firewall Rules**: Only allow connections from known collector IPs
4. **Certificate Monitoring**: Set up alerts for certificate expiry
5. **Rate Limiting**: Configure Envoy rate limiting if needed
6. **Resource Limits**: Set memory limits on containers

## Support

For issues with:
- **Vector Configuration**: Check [Vector docs](https://vector.dev/docs/)
- **Envoy Configuration**: See [Envoy docs](https://www.envoyproxy.io/docs/)
- **mTLS Setup**: Review OpenSSL documentation
