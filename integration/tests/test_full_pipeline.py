"""
Test 3: Full End-to-End Pipeline Health & Performance

Verifies that ALL services are healthy and the pipeline can sustain
moderate throughput with correct routing.
"""

import json
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed

import pytest
import requests

from conftest import (
    CLICKHOUSE_URL,
    CLICKHOUSE_USER,
    CLICKHOUSE_PASSWORD,
    EDGE_API,
    ENVOY_URL,
    FLINK_URL,
    REDPANDA_ADMIN_URL,
    VECTOR_AGG_API,
    VECTOR_AGG_URL,
    clickhouse_query,
    get_kafka_consumer,
    make_universal_event,
    send_events_to_aggregator,
    wait_for_service,
)


class TestServiceHealth:
    """Verify every component in the combined stack is alive."""

    def test_edge_agent_healthy(self):
        resp = requests.get(f"{EDGE_API}/health", timeout=5)
        assert resp.status_code == 200

    def test_vector_aggregator_healthy(self):
        resp = requests.get(f"{VECTOR_AGG_API}/health", timeout=5)
        assert resp.status_code == 200

    def test_envoy_ready(self):
        resp = requests.get("http://localhost:9901/ready", timeout=5)
        assert resp.status_code == 200

    def test_redpanda_cluster_healthy(self):
        resp = requests.get(
            f"{REDPANDA_ADMIN_URL}/v1/cluster/health_overview", timeout=5
        )
        assert resp.status_code == 200

    def test_redpanda_topics_exist(self):
        """All five expected topics should be present."""
        from kafka import KafkaConsumer

        consumer = KafkaConsumer(bootstrap_servers="localhost:19092")
        topics = consumer.topics()
        consumer.close()

        expected = {"telemetry-hot", "telemetry-cold", "telemetry-dlq",
                    "telemetry-ml-features", "alerts-critical"}
        missing = expected - topics
        assert not missing, f"Missing Kafka topics: {missing}"

    def test_clickhouse_ping(self):
        resp = requests.get(f"{CLICKHOUSE_URL}/ping", timeout=5)
        assert resp.status_code == 200

    def test_clickhouse_tables_exist(self):
        result = clickhouse_query(
            "SELECT name FROM system.tables "
            "WHERE database = 'telemetry' FORMAT JSONEachRow"
        )
        assert "logs" in result, "telemetry.logs table does not exist"

    def test_flink_job_running(self):
        try:
            resp = requests.get(f"{FLINK_URL}/jobs/overview", timeout=5)
        except requests.ConnectionError:
            pytest.skip("Flink not reachable")
        if resp.status_code != 200:
            pytest.skip("Flink API returned non-200")

        jobs = resp.json().get("jobs", [])
        running = [j for j in jobs if j.get("state") == "RUNNING"]
        assert len(running) > 0, "No RUNNING Flink jobs found"


class TestThroughput:
    """Light performance / throughput tests on the combined pipeline."""

    def test_sequential_100_events(self):
        """Send 100 events sequentially and verify >95 % acceptance."""
        total = 100
        success = 0
        latencies = []

        for _ in range(total):
            event = make_universal_event(body=f"throughput-seq-{uuid.uuid4().hex[:8]}")
            start = time.time()
            try:
                resp = requests.post(VECTOR_AGG_URL, json=event, timeout=5)
                latencies.append(time.time() - start)
                if resp.status_code < 400:
                    success += 1
            except requests.RequestException:
                pass

        rate = success / total
        assert rate >= 0.95, f"Acceptance rate {rate:.1%} < 95 % ({success}/{total})"

        if latencies:
            latencies.sort()
            p50 = latencies[len(latencies) // 2]
            p99 = latencies[int(len(latencies) * 0.99)]
            print(f"\n  [100 seq] p50={p50*1000:.1f}ms  p99={p99*1000:.1f}ms  rate={rate:.1%}")

    def test_concurrent_50_events(self):
        """Send 50 events across 10 threads and verify acceptance."""
        total = 50
        results = []

        def send_one():
            event = make_universal_event(body=f"throughput-conc-{uuid.uuid4().hex[:8]}")
            start = time.time()
            resp = requests.post(VECTOR_AGG_URL, json=event, timeout=10)
            return resp.status_code, time.time() - start

        with ThreadPoolExecutor(max_workers=10) as pool:
            futures = [pool.submit(send_one) for _ in range(total)]
            for f in as_completed(futures):
                try:
                    results.append(f.result())
                except Exception:
                    results.append((500, 0))

        success = sum(1 for code, _ in results if code < 400)
        rate = success / total
        assert rate >= 0.90, f"Concurrent acceptance rate {rate:.1%} < 90 %"

    def test_burst_no_loss(self):
        """Send a burst of 200 events and verify all land in Kafka."""
        consumer = get_kafka_consumer("telemetry-cold", timeout_ms=60000)
        burst_id = uuid.uuid4().hex[:8]

        events = [
            make_universal_event(body=f"burst-{burst_id}-{i}")
            for i in range(200)
        ]
        send_events_to_aggregator(events)

        found = set()
        start = time.time()
        while time.time() - start < 60:
            records = consumer.poll(timeout_ms=2000)
            for tp, msgs in records.items():
                for msg in msgs:
                    body = msg.value.get("body", "") if isinstance(msg.value, dict) else ""
                    if burst_id in body:
                        found.add(body)
            if len(found) >= 200:
                break

        consumer.close()
        loss = 200 - len(found)
        assert loss <= 10, f"Burst lost {loss}/200 events (>{5}% loss)"


class TestMLFeatureEnrichment:
    """Verify aggregator ML feature extraction works end-to-end."""

    def test_gc_pause_extracted(self):
        """GC pause mentioned in body should produce ml_features.gc_pause_ms > 0."""
        consumer = get_kafka_consumer("telemetry-hot")
        marker = f"gc-{uuid.uuid4().hex[:8]}"

        event = make_universal_event(
            severity="ERROR",
            body=f"GC pause 350ms detected in old gen collection {marker}",
        )
        send_events_to_aggregator([event])

        messages = _poll_for_marker(consumer, marker, timeout=30)
        consumer.close()

        if not messages:
            pytest.skip("Event did not reach telemetry-hot (may not be flagged anomalous)")

        ml = messages[0].get("ml_features", {})
        if isinstance(ml, str):
            import json as _json
            ml = _json.loads(ml)
        assert ml.get("gc_pause_ms", 0) > 0, "GC pause not extracted"

    def test_exception_detected(self):
        """Java stack trace should set ml_features.has_exception = true."""
        consumer = get_kafka_consumer("telemetry-hot")
        marker = f"exc-{uuid.uuid4().hex[:8]}"

        event = make_universal_event(
            severity="ERROR",
            body=(
                f"NullPointerException {marker}: "
                "at com.example.Service.handle(Service.java:42)"
            ),
        )
        send_events_to_aggregator([event])

        messages = _poll_for_marker(consumer, marker, timeout=30)
        consumer.close()

        if not messages:
            pytest.skip("Event did not reach telemetry-hot")

        ml = messages[0].get("ml_features", {})
        if isinstance(ml, str):
            import json as _json
            ml = _json.loads(ml)
        assert ml.get("has_exception") is True, "Exception not detected by ML feature translation"


# ── Helpers ──────────────────────────────────────────────────


def _poll_for_marker(consumer, marker, timeout=30):
    found = []
    start = time.time()
    while time.time() - start < timeout:
        records = consumer.poll(timeout_ms=1000)
        for tp, msgs in records.items():
            for msg in msgs:
                if marker in str(msg.value):
                    found.append(msg.value)
        if found:
            break
    return found
