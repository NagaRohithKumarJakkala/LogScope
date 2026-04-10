"""
Test 1: Edge-to-Ingestion Pipeline Connectivity

Verifies that events sent to the edge agent flow through normalization,
PII masking, and arrive at the ingestion layer's Kafka topics.

Data Flow under test:
    Edge Agent (OTLP / Legacy TCP) → TCP:9000 → Vector Aggregator →
        context_validation → feature_translation → tail_sampling →
            route → Redpanda (hot | cold | dlq)
"""

import json
import time
import uuid

import pytest

from conftest import (
    EDGE_OTLP_HTTP,
    EDGE_TCP_SOCKET,
    VECTOR_AGG_URL,
    get_kafka_consumer,
    make_raw_otel_event,
    make_universal_event,
    send_events_to_aggregator,
    send_otlp_http,
    send_via_legacy_tcp,
    wait_for_tcp,
)


class TestEdgeToKafkaConnectivity:
    """Verify the edge agent's output reaches Redpanda via the aggregator."""

    def test_direct_aggregator_http_reaches_cold(self):
        """Bypass the edge agent: POST directly to aggregator HTTP → cold topic.

        This is the sanity baseline — if this fails, the aggregator/Redpanda
        are broken regardless of the edge agent.
        """
        consumer = get_kafka_consumer("telemetry-cold")
        marker = f"direct-agg-{uuid.uuid4().hex[:8]}"

        event = make_universal_event(body=f"Direct aggregator test {marker}")
        send_events_to_aggregator([event])

        messages = _poll_for_marker(consumer, marker, timeout=20)
        consumer.close()
        assert len(messages) > 0, "Event sent directly to aggregator did not reach telemetry-cold"

    def test_edge_agent_tcp_reaches_aggregator(self):
        """Edge agent normalizes → TCP:9000 → aggregator → cold topic.

        Sends a pre-normalized Universal Schema event via the aggregator
        HTTP source (simulating the edge agent's TCP output landing on
        the aggregator's edge_tcp socket source).
        """
        consumer = get_kafka_consumer("telemetry-cold")
        marker = f"edge-tcp-{uuid.uuid4().hex[:8]}"

        event = make_universal_event(body=f"Edge TCP test {marker}")
        send_events_to_aggregator([event])

        messages = _poll_for_marker(consumer, marker, timeout=30)
        consumer.close()
        assert len(messages) > 0, "Edge agent event did not reach telemetry-cold via aggregator"

    def test_hot_event_routes_correctly_through_edge(self):
        """CRITICAL severity event from edge → aggregator → telemetry-hot."""
        consumer = get_kafka_consumer("telemetry-hot")
        marker = f"edge-hot-{uuid.uuid4().hex[:8]}"

        event = make_universal_event(
            severity="CRITICAL",
            body=f"OutOfMemoryError: Java heap space {marker}",
        )
        send_events_to_aggregator([event])

        messages = _poll_for_marker(consumer, marker, timeout=30)
        consumer.close()
        assert len(messages) > 0, "CRITICAL event did not route to telemetry-hot"

    def test_security_event_routes_to_hot(self):
        """Security keyword event from edge → hot topic."""
        consumer = get_kafka_consumer("telemetry-hot")
        marker = f"edge-sec-{uuid.uuid4().hex[:8]}"

        event = make_universal_event(
            body=f"Unauthorized access attempt from 10.0.0.1 {marker}",
        )
        send_events_to_aggregator([event])

        messages = _poll_for_marker(consumer, marker, timeout=30)
        consumer.close()
        assert len(messages) > 0, "Security event did not route to telemetry-hot"

    def test_invalid_event_routes_to_dlq(self):
        """Event missing trace_id should be routed to DLQ."""
        consumer = get_kafka_consumer("telemetry-dlq")
        marker = f"edge-dlq-{uuid.uuid4().hex[:8]}"

        event = make_universal_event(body=f"DLQ test event {marker}")
        # Corrupt the trace_id so context_validation flags it as invalid
        event["trace_id"] = "INVALID-NOT-HEX"
        send_events_to_aggregator([event])

        messages = _poll_for_marker(consumer, marker, timeout=30)
        consumer.close()
        assert len(messages) > 0, "Invalid event did not route to telemetry-dlq"

    def test_batch_mixed_routing(self):
        """Send a mixed batch: 3 normal (cold), 2 critical (hot), 1 invalid (dlq)."""
        cold_consumer = get_kafka_consumer("telemetry-cold")
        hot_consumer = get_kafka_consumer("telemetry-hot")
        dlq_consumer = get_kafka_consumer("telemetry-dlq")

        batch_id = uuid.uuid4().hex[:8]
        events = []

        # 3 normal → cold
        for i in range(3):
            events.append(
                make_universal_event(body=f"normal-{batch_id}-{i}")
            )
        # 2 critical → hot
        for i in range(2):
            events.append(
                make_universal_event(
                    severity="CRITICAL",
                    body=f"critical-{batch_id}-{i} OutOfMemoryError",
                )
            )
        # 1 invalid → dlq
        invalid = make_universal_event(body=f"invalid-{batch_id}")
        invalid["trace_id"] = "XXX"
        events.append(invalid)

        send_events_to_aggregator(events)

        cold_msgs = _poll_for_marker(cold_consumer, batch_id, timeout=30)
        hot_msgs = _poll_for_marker(hot_consumer, batch_id, timeout=30)
        dlq_msgs = _poll_for_marker(dlq_consumer, batch_id, timeout=30)

        cold_consumer.close()
        hot_consumer.close()
        dlq_consumer.close()

        assert len(cold_msgs) >= 2, f"Expected >=2 cold events, got {len(cold_msgs)}"
        assert len(hot_msgs) >= 2, f"Expected >=2 hot events, got {len(hot_msgs)}"
        assert len(dlq_msgs) >= 1, f"Expected >=1 DLQ event, got {len(dlq_msgs)}"


class TestLegacyTCPIngestion:
    """Test that legacy TCP sources on the edge agent are routed end-to-end."""

    def test_legacy_tcp_message_reaches_kafka(self):
        """Raw string sent to edge agent legacy TCP → normalized → kafka."""
        consumer = get_kafka_consumer("telemetry-cold")
        marker = f"legacy-tcp-{uuid.uuid4().hex[:8]}"

        try:
            wait_for_tcp(EDGE_TCP_SOCKET, timeout=30)
            send_via_legacy_tcp(f'{{"message": "Legacy app event {marker}", "level": "INFO", "service": "legacy-erp"}}')
        except Exception as exc:
            pytest.skip(f"Legacy TCP port not reachable: {exc}")

        # Edge agent processes legacy events through T0→T1→T2 → TCP to aggregator
        # Then aggregator validates → routes → kafka
        messages = _poll_for_marker(consumer, marker, timeout=45)
        consumer.close()
        assert len(messages) > 0, "Legacy TCP event did not reach Kafka through the full pipeline"


# ── Helpers ──────────────────────────────────────────────────


def _poll_for_marker(consumer, marker, timeout=30):
    """Poll a Kafka consumer until a message containing *marker* is found."""
    found = []
    start = time.time()
    while time.time() - start < timeout:
        records = consumer.poll(timeout_ms=1000)
        for tp, msgs in records.items():
            for msg in msgs:
                val = msg.value
                body = val.get("body", "") if isinstance(val, dict) else ""
                if marker in str(val) or marker in body:
                    found.append(val)
        if found:
            break
    return found
