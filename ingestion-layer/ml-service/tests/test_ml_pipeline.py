import json
import os
import sys
import time
from pathlib import Path

import pytest


ML_SERVICE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ML_SERVICE_DIR))


from drain import DrainTemplateMiner  # noqa: E402


def test_drain_extracts_template():
    miner = DrainTemplateMiner(similarity_threshold=0.5)
    t1 = miner.add_log_message("User 123 logged in")
    t2 = miner.add_log_message("User 999 logged in")

    assert t1 == "User 123 logged in"
    assert t2 == "User <*> logged in"


def test_drain_keeps_distinct_templates():
    miner = DrainTemplateMiner(similarity_threshold=0.6)
    miner.add_log_message("Connection timeout to db-01 after 2000 ms")
    tmpl = miner.add_log_message("Startup complete in 42 ms")

    assert "Startup" in tmpl
    assert "Connection" not in tmpl


def _import_app_module():
    pytest.importorskip("fastapi")
    pytest.importorskip("numpy")
    pytest.importorskip("sklearn")
    os.environ.setdefault("ENABLE_SEMANTIC_EMBEDDINGS", "false")
    os.environ.setdefault("MILVUS_ENABLED", "false")
    import app  # noqa: WPS433
    return app


def _sample_event(body: str) -> dict:
    return {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "trace_id": "1" * 32,
        "span_id": "2" * 16,
        "parent_span_id": "none",
        "service_name": "auth",
        "tenant_id": "test-tenant",
        "severity_text": "ERROR",
        "severity": "ERROR",
        "severity_number": 17,
        "category": "otel-application",
        "source_type": "otel",
        "signal_type": "log",
        "status_code": 503,
        "body": body,
        "error_class": "TimeoutError",
        "duration_ms": 123.4,
    }


def test_enrichment_populates_features_and_anomaly_fields(monkeypatch):
    app = _import_app_module()
    monkeypatch.setattr(app, "ENABLE_MINILM", False, raising=False)

    out = app.enrich_log_event(_sample_event("User 123 logged in"))
    features = json.loads(out["ml_features"])

    assert "template_id" in features
    assert "embedding" in features
    assert len(features["embedding"]) == app.EMBED_DIM
    assert "anomaly_score" in out
    assert "is_anomalous" in out


def test_fail_open_on_embedding_dimension_mismatch(monkeypatch):
    app = _import_app_module()

    class _BadEmbed:
        backend = "bad-test-backend"

        def embed(self, _: str):
            return (0.1, 0.2, 0.3)

    monkeypatch.setattr(app, "_embed", _BadEmbed(), raising=True)

    out = app.enrich_log_event(_sample_event("Connection refused for request 42"))
    features = json.loads(out["ml_features"])

    assert out["anomaly_score"] == 0.0
    assert out["is_anomalous"] == 0
    assert features["model_status"] == "fail_open"
    assert features["fail_open_reason"] == "embedding_dimension_mismatch"


def test_anomaly_score_is_valid_range():
    app = _import_app_module()

    out = app.enrich_log_event(_sample_event("Error code 500 for user 1001"))
    score = float(out["anomaly_score"])

    assert 0.0 <= score <= 1.0
    assert int(out["is_anomalous"]) in (0, 1)
