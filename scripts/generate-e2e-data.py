#!/usr/bin/env python3
"""
IDOP End-to-End Data Generator

Sends realistic telemetry through the FULL pipeline:
    Edge Agent (OTLP gRPC :4317) → normalize + PII mask →
        Vector Aggregator → route → Redpanda → ClickHouse (cold) + Flink (hot)
        → visible in Portal (http://localhost:7000) or the Next.js frontend (http://localhost:15000)

Usage:
    python scripts/generate-e2e-data.py                      # 500 events via OTLP
    python scripts/generate-e2e-data.py --count 2000         # 2000 events
    python scripts/generate-e2e-data.py --multi-tenant       # round-robin tenants
    python scripts/generate-e2e-data.py --tenant team-alice  # single tenant
    python scripts/generate-e2e-data.py --skip-verify        # skip ClickHouse check
"""

import argparse
import os
import random
import sys
import time
import uuid
import concurrent.futures
from pathlib import Path
from typing import List, Dict, Optional, Any
from datetime import datetime, timezone

try:
    import requests
    from requests.adapters import HTTPAdapter
except ImportError:
    print("CRITICAL: 'requests' module not found.")
    print("Please install it running: pip install requests")
    sys.exit(1)

# ── Endpoints ──
EDGE_OTLP_HTTP = "http://localhost:4318/v1/logs"
EDGE_HTTP_JSON = "http://localhost:4317"
AGGREGATOR_HTTP = "http://localhost:15005"
CLICKHOUSE_URL = os.getenv("CLICKHOUSE_URL", "http://localhost:15011")
CLICKHOUSE_USER = os.getenv("CLICKHOUSE_USER", "default")
CLICKHOUSE_PASSWORD = os.getenv("CLICKHOUSE_PASSWORD", "changeme")
CLICKHOUSE_DATABASE = os.getenv("CLICKHOUSE_DATABASE", "telemetry")
PORTAL_URL = "http://localhost:7000"
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:15000")
REDPANDA_CONSOLE_URL = f"http://localhost:{os.getenv('REDPANDA_CONSOLE_HOST_PORT', '15010')}"
REPO_ROOT = Path(__file__).resolve().parents[1]
CLICKHOUSE_SCHEMA_DIR = REPO_ROOT / "ingestion-layer" / "clickhouse" / "schemas"
CLICKHOUSE_SCHEMA_FILES = [
    "001_create_databases.sql",
    "002_kafka_engine.sql",
    "003_telemetry_table.sql",
    "004_materialized_view.sql",
]

# ── Data Templates ──
SERVICES = [
    "api-gateway", "user-service", "order-service",
    "payment-service", "inventory-service", "notification-service",
    "auth-service", "search-service",
]

# Fixed redundancy and matched to standard telemetry severity levels
SEVERITIES = ["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "CRITICAL"]
SEVERITY_WEIGHTS = [10, 20, 40, 15, 10, 5]

SEVERITY_NUMBERS = {
    "TRACE": 1, "DEBUG": 5, "INFO": 9, "WARN": 13,
    "ERROR": 17, "CRITICAL": 21, "FATAL": 24,
}

ENVIRONMENTS = ["production", "staging", "development"]
SERVICE_VERSIONS = ["v1.0.0", "v2.3.1", "v3.0.0-rc1"]
TENANTS = ["team-alice", "team-bob", "team-charlie", "team-delta", "team-echo"]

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
    "Payment processed: amount=$42.99 user@example.com card 4111111111111111",
    "User login: john.doe@company.com from 192.168.1.100",
    "JWT token refresh for session: abc123def456",
]


def generate_event(tenant_id: Optional[str] = None) -> Dict[str, Any]:
    """Generate a single telemetry event matching the IDOP Universal Schema."""
    service = random.choice(SERVICES)
    severity = random.choices(SEVERITIES, weights=SEVERITY_WEIGHTS, k=1)[0]
    template = random.choice(LOG_TEMPLATES)

    latency = random.randint(1, 5000)
    status = random.choices(
        [200, 201, 400, 404, 500, 502, 503],
        weights=[50, 10, 5, 5, 10, 5, 5], k=1
    )[0]

    body = template.format(
        latency=latency,
        query_type=random.choice(["SELECT", "INSERT", "UPDATE"]),
        table=random.choice(["users", "orders", "sessions"]),
        session_id=uuid.uuid4().hex[:8],
        active=random.randint(1, 50),
        max=50,
        gc_duration=random.randint(10, 500),
        method=random.choice(["GET", "POST", "PUT", "DELETE"]),
        path=random.choice(["/api/v1/users", "/api/v1/orders", "/api/v1/health"]),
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
        error_class = random.choice(["TimeoutError", "ConnectionError", "RuntimeError", ""])

    now_ns = int(datetime.now(timezone.utc).timestamp() * 1e9)
    trace_id = uuid.uuid4().hex
    span_id = uuid.uuid4().hex[:16]

    return {
        # Tier 1: Identity & Correlation
        "timestamp": str(now_ns),
        "trace_id": trace_id,
        "span_id": span_id,
        "parent_span_id": uuid.uuid4().hex[:16] if random.random() > 0.3 else "none",
        "service_name": service,
        "service_version": random.choice(SERVICE_VERSIONS),
        "tenant_id": tenant_id or random.choice(TENANTS),
        
        # Tier 2: Classification
        "severity_text": severity,
        "severity_number": SEVERITY_NUMBERS.get(severity, 9),
        "category": random.choice(["otel-application", "otel-infrastructure", "legacy-syslog"]),
        "source_type": random.choice(["otel", "legacy"]),
        "signal_type": random.choice(["log", "trace"]),
        "status_code": status if "responded with" in body else 0,
        
        # Tier 3: Content
        "body": body,
        "error_class": error_class,
        
        # Tier 4: Operational Context
        "host_name": f"node-{random.randint(1, 10)}",
        "environment": random.choice(ENVIRONMENTS),
        "deployment_id": f"deploy-{uuid.uuid4().hex[:12]}",
        "duration_ms": round(random.uniform(0.5, 5000.0), 1) if random.random() > 0.2 else -1.0,
        
        # Tier 5: Pipeline Metadata
        "pipeline_ts": str(now_ns + random.randint(100000, 1000000)),
        "pii_masked": False,
        "schema_version": "1.0",
    }


def send_to_edge_http(events: List[Dict[str, Any]]) -> int:
    """Send events to the Aggregator HTTP JSON endpoint."""
    BATCH_SIZE = 50
    CONCURRENCY = 8
    target = AGGREGATOR_HTTP

    session = requests.Session()
    # Match pool size to concurrency to prevent thread starvation
    adapter = HTTPAdapter(pool_connections=CONCURRENCY, pool_maxsize=CONCURRENCY)
    session.mount("http://", adapter)

    def _post_batch(batch: List[Dict[str, Any]]) -> int:
        try:
            resp = session.post(target, json=batch, timeout=10)
            resp.raise_for_status()
            return len(batch)
        except requests.RequestException:
            return 0

    batches = [events[i:i + BATCH_SIZE] for i in range(0, len(events), BATCH_SIZE)]
    sent = 0
    start = time.perf_counter()

    with concurrent.futures.ThreadPoolExecutor(max_workers=CONCURRENCY) as executor:
        for result in executor.map(_post_batch, batches):
            sent += result
            if sent % 200 == 0 or sent == len(events):
                elapsed = time.perf_counter() - start
                rate = sent / elapsed if elapsed > 0 else 0
                print(f"  Sent {sent}/{len(events)} events ({rate:.0f} ev/s)")

    elapsed = time.perf_counter() - start
    rate = sent / elapsed if elapsed > 0 else 0
    print(f"  Done: {sent}/{len(events)} events in {elapsed:.1f}s ({rate:.0f} events/sec)")
    
    session.close()
    return sent


def clickhouse_query(
    query: str,
    *,
    default_format: str = "JSON",
    timeout: int = 10,
    method: str = "GET",
) -> requests.Response:
    """Run a ClickHouse HTTP query using the configured credentials."""
    request_kwargs = {
        "params": {
            "user": CLICKHOUSE_USER,
            "password": CLICKHOUSE_PASSWORD,
            "default_format": default_format,
        },
        "timeout": timeout,
    }

    if method.upper() == "POST":
        request_kwargs["data"] = query.encode("utf-8")
    else:
        request_kwargs["params"]["query"] = query

    request_method = requests.post if method.upper() == "POST" else requests.get
    return request_method(CLICKHOUSE_URL, **request_kwargs)


def clickhouse_table_exists(database: str, table: str) -> bool:
    query = (
        "SELECT count() AS cnt FROM system.tables "
        f"WHERE database = '{database}' AND name = '{table}'"
    )
    try:
        resp = clickhouse_query(query)
        resp.raise_for_status()
        payload = resp.json()
        if not payload.get("data"):
            return False
        return int(payload["data"][0]["cnt"]) > 0
    except (requests.RequestException, ValueError, KeyError, TypeError):
        return False


def iter_sql_statements(schema_sql: str):
    """Yield executable SQL statements from a schema file."""
    cleaned_lines = []
    for line in schema_sql.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("--"):
            continue
        cleaned_lines.append(line)

    cleaned_sql = "\n".join(cleaned_lines)
    for statement in cleaned_sql.split(";"):
        statement = statement.strip()
        if statement:
            yield statement


def bootstrap_clickhouse_schema() -> bool:
    """Apply the ClickHouse schema when the live instance is missing telemetry tables."""
    if clickhouse_table_exists(CLICKHOUSE_DATABASE, "logs"):
        return True

    print("  ClickHouse telemetry schema is missing; bootstrapping schema files...")
    for schema_name in CLICKHOUSE_SCHEMA_FILES:
        schema_path = CLICKHOUSE_SCHEMA_DIR / schema_name
        try:
            schema_sql = schema_path.read_text(encoding="utf-8")
        except OSError as exc:
            print(f"  ✗ Failed to read {schema_path}: {exc}")
            return False

        for statement in iter_sql_statements(schema_sql):
            try:
                resp = clickhouse_query(statement, default_format="JSON", timeout=30, method="POST")
                resp.raise_for_status()
            except requests.RequestException as exc:
                print(f"  ✗ Failed to apply {schema_name}: {exc}")
                return False

    if clickhouse_table_exists(CLICKHOUSE_DATABASE, "logs"):
        print("  ✓ ClickHouse schema is ready")
        return True

    print("  ✗ ClickHouse schema bootstrap completed, but telemetry.logs is still missing")
    return False


def verify_clickhouse(expected_count: int, timeout: int = 30) -> bool:
    """Query ClickHouse to verify data arrived in the cold path table."""
    print(f"\n  Waiting up to {timeout}s for data to appear in ClickHouse...")
    if not bootstrap_clickhouse_schema():
        return False

    query = f"SELECT count() as cnt FROM {CLICKHOUSE_DATABASE}.logs"

    for _ in range(timeout):
        try:
            resp = clickhouse_query(query, default_format="JSON", timeout=5)
            if resp.status_code == 200:
                data = resp.json()
                count = int(data["data"][0]["cnt"])
                
                if count > 0:
                    print(f"  ✓ ClickHouse has {count} rows in telemetry.logs")

                    # Show sample data
                    sample_q = (
                        "SELECT service_name, severity_text, tenant_id, "
                        "substring(body, 1, 80) as body_preview "
                        f"FROM {CLICKHOUSE_DATABASE}.logs "
                        "ORDER BY timestamp DESC LIMIT 5"
                    )
                    sample_resp = clickhouse_query(sample_q, default_format="PrettyCompact", timeout=5)
                    if sample_resp.status_code == 200:
                        print("\n  Latest events in ClickHouse:")
                        for line in sample_resp.text.strip().split("\n"):
                            print(f"    {line}")
                    return True
            elif resp.status_code == 404:
                if not bootstrap_clickhouse_schema():
                    return False
        except requests.RequestException:
            pass
        time.sleep(1)

    print(f"  ✗ No data in ClickHouse after {timeout}s (pipeline may still be processing)")
    return False


def verify_portal() -> bool:
    """Check if the portal is accessible."""
    candidates = [
        ("Portal", PORTAL_URL, "/health"),
        ("Frontend", FRONTEND_URL, "/"),
    ]

    for label, base_url, path in candidates:
        try:
            resp = requests.get(f"{base_url}{path}", timeout=3)
            if resp.status_code < 400:
                print(f"  ✓ {label} is up at {base_url}")
                print(f"    Open {base_url} in your browser to view the data!")
                return True
        except requests.RequestException:
            continue

    print(f"  ✗ Portal/frontend not reachable at {PORTAL_URL} or {FRONTEND_URL}")
    return False


def main() -> None:
    parser = argparse.ArgumentParser(
        description="IDOP End-to-End Data Generator — sends telemetry through Edge→Ingestion→Storage→Portal"
    )
    parser.add_argument("--count", type=int, default=500,
                        help="Number of events to generate (default: 500)")
    parser.add_argument("--tenant", type=str, default=None,
                        help="Fixed tenant_id for all events")
    parser.add_argument("--multi-tenant", action="store_true",
                        help="Generate events for all predefined tenants (round-robin)")
    parser.add_argument("--skip-verify", action="store_true",
                        help="Skip ClickHouse/Portal verification")
    args = parser.parse_args()

    print("═══════════════════════════════════════════════════════════")
    print(" IDOP End-to-End Data Generator")
    print("═══════════════════════════════════════════════════════════\n")

    tenant_label = args.tenant or ("multi-tenant" if args.multi_tenant else "random")
    print(f"  Events:  {args.count}")
    print(f"  Tenants: {tenant_label}")
    print(f"  Target:  Vector Aggregator HTTP ({AGGREGATOR_HTTP})\n")

    # Generate events
    print("Step 1: Generating events...")
    events = []
    for i in range(args.count):
        if args.tenant:
            tid = args.tenant
        elif args.multi_tenant:
            tid = TENANTS[i % len(TENANTS)]
        else:
            tid = None
        events.append(generate_event(tenant_id=tid))
        
    print(f"  Generated {len(events)} events\n")

    # Send through pipeline
    print("Step 2: Sending to pipeline...")
    sent = send_to_edge_http(events)
    print()

    if args.skip_verify:
        print("Step 3: Skipped verification (--skip-verify)")
    else:
        print("Step 3: Verifying data in ClickHouse...")
        verify_clickhouse(sent)
        print()

        print("Step 4: Checking Portal / Frontend...")
        verify_portal()

    print("\n═══════════════════════════════════════════════════════════")
    print(" Pipeline Summary")
    print("═══════════════════════════════════════════════════════════")
    print(f"  Events generated:  {len(events)}")
    print(f"  Events sent:       {sent}")
    print(f"  Pipeline path:     Aggregator HTTP → Validate → Feature Extract")
    print(f"                     → Tail Sample → Route → Redpanda → ClickHouse\n")
    print("  View your data:")
    print(f"    Portal:       {PORTAL_URL}")
    print(f"    Frontend:     {FRONTEND_URL}")
    print(f"    Grafana:      http://localhost:15015")
    print(f"    Redpanda UI:  {REDPANDA_CONSOLE_URL}")
    print(f"    ClickHouse:   {CLICKHOUSE_URL}")
    print("═══════════════════════════════════════════════════════════")

if __name__ == "__main__":
    main()
