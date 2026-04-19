"""
Generate sample telemetry data for the IDOP Ingestion Layer.

Produces realistic telemetry events matching the Universal Telemetry Schema
and pushes them to the Vector Aggregator HTTP endpoint, directly to Redpanda,
or alternating between both.

Usage examples:

    python generate-test-data.py --mode http --count 1000
    python generate-test-data.py --mode kafka --count 5000
    python generate-test-data.py --mode mixed --count 2000
    python generate-test-data.py --mode http --count 1000 --envoy
    python generate-test-data.py --mode http --count 500 --tenant team-alice
    python generate-test-data.py --mode http --count 200 --multi-tenant
    python generate-test-data.py --mode kafka --kafka-route cold-only
"""

import argparse
import json
import os
import random
import sys
import uuid
from datetime import datetime, timezone

# ─────────────────────────────────────────────
# Configuration
# ─────────────────────────────────────────────

VECTOR_HTTP_URL = "http://localhost:15005"
ENVOY_URL = "http://localhost:15001"
REDPANDA_BROKER = "localhost:15006"

TOPIC_HOT = os.getenv("TOPIC_HOT", "telemetry-hot")
TOPIC_COLD = os.getenv("TOPIC_COLD", "telemetry-cold")

HOT_SEVERITIES = {"ERROR", "CRITICAL", "FATAL"}

SECURITY_KEYWORDS = (
    "unauthorized",
    "forbidden",
    "authentication fail",
    "invalid token",
    "sql injection",
    "xss",
)

SERVICES = [
    "api-gateway", "user-service", "order-service",
    "payment-service", "inventory-service", "notification-service",
    "auth-service", "search-service",
]

SEVERITIES = ["DEBUG", "INFO", "INFO", "INFO", "WARN", "ERROR", "CRITICAL"]
SEVERITY_WEIGHTS = [5, 30, 30, 30, 15, 8, 2]

SEVERITY_NUMBERS = {
    "TRACE": 1, "DEBUG": 5, "INFO": 9, "WARN": 13,
    "ERROR": 17, "CRITICAL": 21, "FATAL": 24,
}

CATEGORIES = ["otel-application", "otel-infrastructure", "legacy-syslog"]
SOURCE_TYPES = ["otel", "legacy"]
SIGNAL_TYPES = ["log", "trace"]

ENVIRONMENTS = ["production", "staging", "development"]

SERVICE_VERSIONS = [
    "v1.0.0", "v2.3.1", "v3.0.0-rc1", "unknown"
]

TENANTS = [
    "team-alice", "team-bob", "team-charlie",
    "team-delta", "team-echo",
]

LOG_TEMPLATES = [
    "Request processed successfully in {latency}ms",
    "Database query completed: {query_type} on {table}",
    "Cache hit for key: session:{session_id}",
    "Connection pool: {active}/{max} active connections",
    "GC pause detected: {gc_duration}ms stop-the-world",
    "HTTP {method} {path} responded with {status} in {latency}ms",
    "Authentication failed for user: redacted_user",
    "Connection timeout to downstream service: {target_service}",
    "OutOfMemoryError: Java heap space",
    "NullPointerException at com.idop.service.Handler.process",
    "Circuit breaker OPEN for {target_service}",
    "Rate limit exceeded for client: {client_id}",
    "TLS handshake completed with {target_service}",
    "Kafka consumer lag: {lag} messages on partition {partition}",
    "Unauthorized access attempt from IP: 10.0.x.x",
]


# ─────────────────────────────────────────────
# Utility helpers
# ─────────────────────────────────────────────

def generate_trace_id():
    return uuid.uuid4().hex


def generate_span_id():
    return uuid.uuid4().hex[:16]


def route_topic_for_kafka(event, route_mode="pipeline"):
    """Determine Kafka topic based on severity/security rules."""
    if route_mode == "cold-only":
        return TOPIC_COLD

    severity = str(event.get("severity_text", "INFO")).upper()
    body = str(event.get("body", "")).lower()

    is_security = any(keyword in body for keyword in SECURITY_KEYWORDS)

    if severity in HOT_SEVERITIES or is_security:
        return TOPIC_HOT

    return TOPIC_COLD


# ─────────────────────────────────────────────
# Telemetry generation
# ─────────────────────────────────────────────

def generate_event(tenant_id=None):

    service = random.choice(SERVICES)
    severity = random.choices(SEVERITIES, weights=SEVERITY_WEIGHTS, k=1)[0]
    template = random.choice(LOG_TEMPLATES)

    latency = random.randint(1, 5000)
    gc_duration = random.randint(10, 500)

    status = random.choices(
        [200, 201, 400, 404, 500, 502, 503],
        weights=[50, 10, 5, 5, 10, 5, 5],
        k=1,
    )[0]

    body = template.format(
        latency=latency,
        query_type=random.choice(["SELECT", "INSERT", "UPDATE"]),
        table=random.choice(["users", "orders", "sessions"]),
        session_id=uuid.uuid4().hex[:8],
        active=random.randint(1, 50),
        max=50,
        gc_duration=gc_duration,
        method=random.choice(["GET", "POST", "PUT", "DELETE"]),
        path=random.choice([
            "/api/v1/users",
            "/api/v1/orders",
            "/api/v1/health",
        ]),
        status=status,
        target_service=random.choice(SERVICES),
        client_id=uuid.uuid4().hex[:8],
        lag=random.randint(0, 10000),
        partition=random.randint(0, 11),
    )

    error_class = ""
    if "Exception" in body or "Error" in body:
        for token in body.split():
            if token.endswith("Exception") or token.endswith("Error"):
                error_class = token.rstrip(":,.")
                break

    if not error_class and severity in ("ERROR", "CRITICAL"):
        error_class = random.choice([
            "TimeoutError",
            "ConnectionError",
            "RuntimeError",
            "",
        ])

    now_ns = int(datetime.now(timezone.utc).timestamp() * 1e9)

    event = {
        "timestamp": str(now_ns),
        "trace_id": generate_trace_id(),
        "span_id": generate_span_id(),
        "parent_span_id": generate_span_id()
        if random.random() > 0.3 else "none",

        "service_name": service,
        "service_version": random.choice(SERVICE_VERSIONS),
        "tenant_id": tenant_id or random.choice(TENANTS),

        "severity_text": severity,
        "severity_number": SEVERITY_NUMBERS.get(severity, 9),
        "category": random.choice(CATEGORIES),
        "source_type": random.choice(SOURCE_TYPES),
        "signal_type": random.choice(SIGNAL_TYPES),
        "status_code": status if "responded with" in body else 0,

        "body": body,
        "error_class": error_class,

        "host_name": f"node-{random.randint(1,10)}",
        "environment": random.choice(ENVIRONMENTS),
        "deployment_id": f"deploy-{uuid.uuid4().hex[:12]}",
        "duration_ms": (
            round(random.uniform(0.5, 5000.0), 1)
            if random.random() > 0.2 else -1.0
        ),

        "pipeline_ts": str(now_ns + random.randint(100000, 1000000)),
        "pii_masked": True,
    }

    return event


# ─────────────────────────────────────────────
# HTTP sending
# ─────────────────────────────────────────────

def send_http(events, url):

    try:
        import requests
        from requests.adapters import HTTPAdapter
        import concurrent.futures
        import time

        session = requests.Session()
        adapter = HTTPAdapter(pool_connections=20, pool_maxsize=20)
        session.mount("http://", adapter)

        BATCH_SIZE = 100
        CONCURRENCY = 10

        def send_batch(batch):
            try:
                r = session.post(url, json=batch, timeout=10)
                return len(batch) if r.status_code < 300 else 0
            except Exception:
                return 0

        batches = [
            events[i:i+BATCH_SIZE]
            for i in range(0, len(events), BATCH_SIZE)
        ]

        sent = 0
        start = time.perf_counter()

        with concurrent.futures.ThreadPoolExecutor(max_workers=CONCURRENCY) as exe:
            for result in exe.map(send_batch, batches):
                sent += result

        elapsed = time.perf_counter() - start
        rate = sent / elapsed if elapsed else 0

        print(f"HTTP sent {sent}/{len(events)} events ({rate:.0f}/s)")

        session.close()

    except ImportError:

        import urllib.request

        for i, event in enumerate(events):
            data = json.dumps(event).encode()

            req = urllib.request.Request(
                url,
                data=data,
                headers={"Content-Type": "application/json"},
            )

            try:
                urllib.request.urlopen(req, timeout=5)
            except Exception as e:
                print(f"Failed event {i}: {e}", file=sys.stderr)


# ─────────────────────────────────────────────
# Kafka sending
# ─────────────────────────────────────────────

def send_kafka(events, route_mode="pipeline"):

    try:
        from kafka import KafkaProducer
    except ImportError:
        print("Install kafka-python: pip install kafka-python")
        sys.exit(1)

    producer = KafkaProducer(
        bootstrap_servers=REDPANDA_BROKER,
        value_serializer=lambda v: json.dumps(v).encode(),
        key_serializer=lambda k: k.encode() if k else None,
    )

    hot = 0
    cold = 0

    for i, event in enumerate(events):

        topic = route_topic_for_kafka(event, route_mode)

        producer.send(topic, key=event["trace_id"], value=event)

        if topic == TOPIC_HOT:
            hot += 1
        else:
            cold += 1

        if (i+1) % 500 == 0:
            print(f"Produced {i+1}/{len(events)} (hot={hot}, cold={cold})")

    producer.flush()
    producer.close()

    print(f"Kafka summary: hot={hot}, cold={cold}")


# ─────────────────────────────────────────────
# Mixed sending
# ─────────────────────────────────────────────

def send_mixed(events, url, route_mode="pipeline"):

    import urllib.request

    try:
        from kafka import KafkaProducer
    except ImportError:
        print("Kafka unavailable — using HTTP only")
        send_http(events, url)
        return

    producer = KafkaProducer(
        bootstrap_servers=REDPANDA_BROKER,
        value_serializer=lambda v: json.dumps(v).encode(),
        key_serializer=lambda k: k.encode() if k else None,
    )

    http_count = 0
    hot = 0
    cold = 0

    for i, event in enumerate(events):

        if i % 2 == 0:

            data = json.dumps(event).encode()

            req = urllib.request.Request(
                url,
                data=data,
                headers={"Content-Type": "application/json"},
            )

            try:
                urllib.request.urlopen(req, timeout=5)
                http_count += 1
            except Exception as e:
                print(f"HTTP fail {i}: {e}", file=sys.stderr)

        else:

            topic = route_topic_for_kafka(event, route_mode)

            producer.send(topic, key=event["trace_id"], value=event)

            if topic == TOPIC_HOT:
                hot += 1
            else:
                cold += 1

        if (i+1) % 200 == 0:
            print(
                f"Processed {i+1}/{len(events)} "
                f"(HTTP={http_count}, hot={hot}, cold={cold})"
            )

    producer.flush()
    producer.close()


# ─────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────

def main():

    parser = argparse.ArgumentParser()

    parser.add_argument("--mode", choices=["http","kafka","mixed"], default="http")
    parser.add_argument("--count", type=int, default=1000)

    parser.add_argument("--envoy", action="store_true")

    parser.add_argument("--tenant", type=str)

    parser.add_argument("--multi-tenant", action="store_true")

    parser.add_argument(
        "--kafka-route",
        choices=["pipeline","cold-only"],
        default="pipeline"
    )

    args = parser.parse_args()

    http_target = ENVOY_URL if args.envoy else VECTOR_HTTP_URL

    print(f"Generating {args.count} events")

    events = []

    for i in range(args.count):

        if args.tenant:
            tid = args.tenant
        elif args.multi_tenant:
            tid = TENANTS[i % len(TENANTS)]
        else:
            tid = None

        events.append(generate_event(tid))

    print("Sending events...")

    if args.mode == "http":
        send_http(events, http_target)

    elif args.mode == "kafka":
        send_kafka(events, args.kafka_route)

    else:
        send_mixed(events, http_target, args.kafka_route)

    print("Done")


if __name__ == "__main__":
    main()