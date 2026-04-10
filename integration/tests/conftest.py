"""
Shared fixtures for Edge Agent ↔ Ingestion Layer integration tests.

Service topology (integration docker-compose):
    OTel gRPC → vector-edge:4317 → TCP:9000 → vector-aggregator →
        Redpanda (hot/cold/dlq) → ClickHouse (cold) + Flink (hot)
"""

import json
import os
import socket
import time
import uuid

import pytest
import requests

# ── Service URLs (host ports from integration docker-compose) ──
EDGE_OTLP_GRPC = os.getenv("EDGE_OTLP_GRPC", "localhost:4317")
EDGE_OTLP_HTTP = os.getenv("EDGE_OTLP_HTTP", "http://localhost:4318")
EDGE_API = os.getenv("EDGE_API", "http://localhost:8686")
EDGE_SYSLOG = os.getenv("EDGE_SYSLOG", "localhost:5140")
EDGE_TCP_SOCKET = os.getenv("EDGE_TCP_SOCKET", "localhost:9001")

VECTOR_AGG_URL = os.getenv("VECTOR_AGG_URL", "http://localhost:8687")
VECTOR_AGG_API = os.getenv("VECTOR_AGG_API", "http://localhost:18686")

ENVOY_URL = os.getenv("ENVOY_URL", "http://localhost:10000")

REDPANDA_BROKER = os.getenv("REDPANDA_BROKER", "localhost:19092")
REDPANDA_ADMIN_URL = os.getenv("REDPANDA_ADMIN_URL", "http://localhost:9644")

CLICKHOUSE_URL = os.getenv("CLICKHOUSE_URL", "http://localhost:8123")
CLICKHOUSE_USER = os.getenv("CLICKHOUSE_USER", "default")
CLICKHOUSE_PASSWORD = os.getenv("CLICKHOUSE_PASSWORD", "changeme")

FLINK_URL = os.getenv("FLINK_URL", "http://localhost:8081")


# ── Helpers ──────────────────────────────────────────────────


def wait_for_service(url, timeout=90, interval=3):
    """Block until *url* returns a non-5xx response."""
    deadline = time.time() + timeout
    last_err = None
    while time.time() < deadline:
        try:
            resp = requests.get(url, timeout=5)
            if resp.status_code < 500:
                return True
        except requests.ConnectionError as exc:
            last_err = exc
        time.sleep(interval)
    pytest.skip(f"Service at {url} not reachable after {timeout}s (last error: {last_err})")


def wait_for_tcp(host_port, timeout=60, interval=2):
    """Block until a TCP port is accepting connections."""
    host, port = host_port.split(":")
    port = int(port)
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=3):
                return True
        except OSError:
            pass
        time.sleep(interval)
    pytest.skip(f"TCP {host_port} not reachable after {timeout}s")


def clickhouse_query(sql):
    """Execute a ClickHouse SQL query via HTTP and return text result."""
    resp = requests.post(
        CLICKHOUSE_URL,
        params={"user": CLICKHOUSE_USER, "password": CLICKHOUSE_PASSWORD},
        data=sql,
        timeout=15,
    )
    resp.raise_for_status()
    return resp.text.strip()


def get_kafka_consumer(topic, group_id=None, timeout_ms=30000):
    """Create a KafkaConsumer positioned at the live end of the topic.

    Uses assign() + end_offsets() + seek() so the consumer's position
    is locked BEFORE any test event is produced.
    """
    from kafka import KafkaConsumer, TopicPartition

    consumer = KafkaConsumer(
        bootstrap_servers=REDPANDA_BROKER,
        group_id=group_id or f"integ-{uuid.uuid4().hex[:8]}",
        auto_offset_reset="latest",
        consumer_timeout_ms=timeout_ms,
        value_deserializer=lambda m: json.loads(m.decode("utf-8")),
    )

    partitions = None
    for _ in range(15):
        partitions = consumer.partitions_for_topic(topic)
        if partitions:
            break
        time.sleep(0.5)

    tps = [TopicPartition(topic, p) for p in sorted(partitions or [0])]
    consumer.assign(tps)

    end_offsets = consumer.end_offsets(tps)
    for tp, offset in end_offsets.items():
        consumer.seek(tp, offset)

    return consumer


# ── Raw event factories ──────────────────────────────────────
# These create *raw* events as an upstream app would emit them.
# The edge agent is expected to normalize + PII-mask them.


def make_raw_otel_event(
    service_name="integration-svc",
    severity="INFO",
    body="Integration test log event",
    trace_id=None,
    span_id=None,
):
    """Create a raw log event in the shape that the OTLP HTTP source expects."""
    return {
        "resourceLogs": [
            {
                "resource": {
                    "attributes": [
                        {"key": "service.name", "value": {"stringValue": service_name}},
                    ]
                },
                "scopeLogs": [
                    {
                        "logRecords": [
                            {
                                "timeUnixNano": str(int(time.time() * 1e9)),
                                "severityText": severity,
                                "body": {"stringValue": body},
                                "traceId": trace_id or uuid.uuid4().hex,
                                "spanId": span_id or uuid.uuid4().hex[:16],
                            }
                        ]
                    }
                ],
            }
        ]
    }


def make_universal_event(
    service_name="integration-svc",
    severity="INFO",
    body="Integration test log event",
    trace_id=None,
    is_anomalous=False,
):
    """Create an event in the Universal Telemetry Schema (post-edge-agent)."""
    now_ns = str(int(time.time() * 1e9))
    return {
        "timestamp": now_ns,
        "trace_id": trace_id or uuid.uuid4().hex,
        "span_id": uuid.uuid4().hex[:16],
        "parent_span_id": "none",
        "service_name": service_name,
        "service_version": "v1.0.0",
        "severity_text": severity,
        "severity_number": {
            "TRACE": 1, "DEBUG": 5, "INFO": 9, "WARN": 13,
            "ERROR": 17, "CRITICAL": 21, "FATAL": 21,
        }.get(severity, 9),
        "category": "otel-application",
        "source_type": "otel",
        "signal_type": "log",
        "status_code": 0,
        "body": body,
        "error_class": "",
        "host_name": "integ-node-1",
        "environment": "integration",
        "deployment_id": f"deploy-{uuid.uuid4().hex[:12]}",
        "duration_ms": -1.0,
        "pipeline_ts": str(int(time.time() * 1e9) + 100_000),
        "pii_masked": True,
    }


def send_events_to_aggregator(events, url=VECTOR_AGG_URL):
    """POST events directly to the aggregator HTTP JSON source."""
    results = []
    for event in events:
        resp = requests.post(url, json=event, timeout=10)
        results.append(resp.status_code)
    return results


def send_otlp_http(event_payload, url=None):
    """POST an OTLP-formatted payload to the edge agent's HTTP source."""
    target = url or f"{EDGE_OTLP_HTTP}/v1/logs"
    resp = requests.post(target, json=event_payload, timeout=10)
    return resp.status_code


def send_via_legacy_tcp(message, host_port=None):
    """Send a raw string to the edge agent's legacy TCP socket source."""
    hp = host_port or EDGE_TCP_SOCKET
    host, port = hp.split(":")
    with socket.create_connection((host, int(port)), timeout=5) as sock:
        sock.sendall((message + "\n").encode())


# ── Session-scoped service readiness ─────────────────────────


@pytest.fixture(scope="session", autouse=True)
def ensure_services():
    """Wait for all critical services to become healthy."""
    wait_for_service(f"{EDGE_API}/health")
    wait_for_service(f"{VECTOR_AGG_API}/health")
    wait_for_service(f"{REDPANDA_ADMIN_URL}/v1/cluster/health_overview")
    wait_for_service(f"{CLICKHOUSE_URL}/ping")
    # Allow Flink to be optional (hot path tests will skip if down)
    try:
        wait_for_service(f"{FLINK_URL}/overview", timeout=30)
    except Exception:
        pass
