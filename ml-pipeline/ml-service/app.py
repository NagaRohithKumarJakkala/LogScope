"""IDOP async ML enrichment service.

Implements REQ-3.1..3.4 in a fail-open manner:
- Streaming Drain template extraction
- all-MiniLM-L6-v2 embeddings (hash fallback)
- Feature fusion with telemetry context
- Isolation Forest anomaly scoring (+ optional frequency z-score)

If any stage fails, returns safe defaults and never blocks ingestion.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import threading
import time
import uuid
from collections import deque
from contextlib import asynccontextmanager
from dataclasses import dataclass
from functools import lru_cache
from datetime import datetime, timezone
from typing import Any, Deque, Dict, List, Optional, Tuple

import numpy as np
import joblib
from fastapi import FastAPI
from pydantic import BaseModel
from sklearn.ensemble import IsolationForest
from sklearn.feature_extraction.text import HashingVectorizer

from drain import DrainTemplateMiner
from milvus_store import MilvusVectorStore

try:
    import clickhouse_connect

    _CLICKHOUSE_AVAILABLE = True
except Exception:  # pragma: no cover
    clickhouse_connect = None  # type: ignore
    _CLICKHOUSE_AVAILABLE = False

log = logging.getLogger("idop.ml-service")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

EMBED_DIM = 384
EMBEDDING_MODEL_NAME = os.getenv("EMBEDDING_MODEL_NAME", "sentence-transformers/all-MiniLM-L6-v2")
ENABLE_MINILM = os.getenv("ENABLE_SEMANTIC_EMBEDDINGS", "true").lower() == "true"
MAX_STAGE_MS = int(os.getenv("ML_MAX_STAGE_MS", "50"))
ISO_CONTAMINATION = float(os.getenv("ISO_CONTAMINATION", "0.05"))
ISO_WARMUP_SAMPLES = int(os.getenv("ISO_WARMUP_SAMPLES", "256"))
ISO_REFIT_INTERVAL_SEC = int(os.getenv("ISO_REFIT_INTERVAL_SEC", "300"))
FREQ_Z_THRESHOLD = float(os.getenv("FREQ_Z_THRESHOLD", "3.0"))
MILVUS_ENABLED = os.getenv("MILVUS_ENABLED", "true").lower() == "true"
MILVUS_HOST = os.getenv("MILVUS_HOST", "milvus")
MILVUS_PORT = int(os.getenv("MILVUS_PORT", "19530"))
MILVUS_COLLECTION = os.getenv("MILVUS_COLLECTION", "telemetry_log_vectors")
CLICKHOUSE_ENABLED = os.getenv("CLICKHOUSE_ENABLED", "true").lower() == "true"
CLICKHOUSE_HOST = os.getenv("CLICKHOUSE_HOST", "clickhouse")
CLICKHOUSE_PORT = int(os.getenv("CLICKHOUSE_PORT", "15011"))
CLICKHOUSE_USER = os.getenv("CLICKHOUSE_USER", "default")
CLICKHOUSE_PASSWORD = os.getenv("CLICKHOUSE_PASSWORD", "changeme")
CLICKHOUSE_DATABASE = os.getenv("CLICKHOUSE_DATABASE", "telemetry")
CLICKHOUSE_LOG_TABLE = os.getenv("CLICKHOUSE_LOG_TABLE", "telemetry.logs")

_NOISE_FIELDS = {
    "timestamp",
    "trace_id",
    "span_id",
    "parent_span_id",
    "request_id",
    "pipeline_ts",
    "deployment_id",
    "aggregator_received_at",
}

_UUID_RE = re.compile(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\b")
_HEX_RE = re.compile(r"\b[0-9a-fA-F]{12,}\b")
_NUM_RE = re.compile(r"\b\d+\b")
_IP_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")


def _safe_float(v: Any, default: float = 0.0) -> float:
    try:
        return float(v)
    except Exception:
        return default


def _safe_int(v: Any, default: int = 0) -> int:
    try:
        return int(v)
    except Exception:
        return default


def _severity_num(event: Dict[str, Any]) -> int:
    if "severity_number" in event:
        return _safe_int(event.get("severity_number"), 9)
    sev = str(event.get("severity_text") or event.get("severity") or "INFO").upper()
    mapping = {"TRACE": 1, "DEBUG": 5, "INFO": 9, "WARN": 13, "WARNING": 13, "ERROR": 17, "CRITICAL": 21, "FATAL": 24}
    return mapping.get(sev, 9)


def _sanitize_text(text: str) -> str:
    t = _UUID_RE.sub("<*>", text)
    t = _IP_RE.sub("<*>", t)
    t = _HEX_RE.sub("<*>", t)
    t = _NUM_RE.sub("<*>", t)
    return re.sub(r"\s+", " ", t).strip()


def normalize_log(event: Dict[str, Any]) -> str:
    level = str(event.get("severity_text") or event.get("severity") or "INFO").upper()
    service = str(event.get("service_name") or "unknown")
    body = _sanitize_text(str(event.get("body") or event.get("message") or ""))

    parts: List[str] = [f"level={level}", f"service={service}"]
    if body:
        parts.append(f"msg={body}")

    for key in sorted(event.keys()):
        if key in _NOISE_FIELDS or key in {"body", "message", "severity_text", "severity", "service_name", "ml_features"}:
            continue
        value = event.get(key)
        if value is None or value == "" or isinstance(value, (dict, list)):
            continue
        parts.append(f"{key}={_sanitize_text(str(value))}")
    return " ".join(parts)[:2048]


def _template_id(template: str) -> str:
    return hashlib.sha1(template.encode("utf-8", errors="ignore")).hexdigest()


class EmbeddingEngine:
    def __init__(self) -> None:
        self.backend = "hash"
        self._st = None
        self._hash = HashingVectorizer(
            n_features=EMBED_DIM,
            alternate_sign=False,
            norm=None,  # type: ignore[arg-type]
            lowercase=True,
            token_pattern=r"(?u)\b\w+\b",
        )
        if ENABLE_MINILM:
            try:
                from sentence_transformers import SentenceTransformer  # type: ignore

                self._st = SentenceTransformer(EMBEDDING_MODEL_NAME, device="cpu")
                self.backend = "all-MiniLM-L6-v2"
                log.info("Embedding backend=%s", self.backend)
            except Exception as exc:
                self.backend = "hash"
                log.warning("MiniLM unavailable; fallback hash embedding (%s)", exc)

    @lru_cache(maxsize=8192)
    def embed(self, text: str) -> Tuple[float, ...]:
        if self._st is not None:
            vec = self._st.encode([text], convert_to_numpy=True, normalize_embeddings=True)[0]
            return tuple(np.asarray(vec, dtype=np.float32).tolist())
        dense = self._hash.transform([text]).toarray()[0].astype(np.float32)  # type: ignore[call-arg]
        norm = float(np.linalg.norm(dense))
        if norm > 0:
            dense = dense / norm
        return tuple(dense.tolist())


@dataclass
class FreqState:
    timestamps: Deque[float]
    samples: Deque[float]
    last_snapshot_ts: float


class FrequencyTracker:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._states: Dict[str, FreqState] = {}

    def update(self, key: str, now_ts: float) -> Tuple[float, bool]:
        with self._lock:
            state = self._states.get(key)
            if state is None:
                state = FreqState(deque(maxlen=4096), deque(maxlen=240), 0.0)
                self._states[key] = state

            cutoff = now_ts - 300.0
            while state.timestamps and state.timestamps[0] < cutoff:
                state.timestamps.popleft()
            state.timestamps.append(now_ts)
            current_count = float(len(state.timestamps))

            if now_ts - state.last_snapshot_ts >= 5.0:
                state.samples.append(current_count)
                state.last_snapshot_ts = now_ts

            if len(state.samples) < 10:
                return 0.0, False

            arr = np.asarray(state.samples, dtype=np.float32)
            mu = float(arr.mean())
            sigma = float(arr.std())
            if sigma <= 1e-6:
                return 0.0, False
            z = (current_count - mu) / sigma
            return z, z >= FREQ_Z_THRESHOLD and current_count >= 8.0


class IsolationScorer:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._model: Optional[IsolationForest] = None
        self._buffer: Deque[np.ndarray] = deque(maxlen=8192)
        self._fit_inflight = False
        self._last_fit = 0.0

    def _fit_async(self, matrix: np.ndarray) -> None:
        def _fit() -> None:
            try:
                model = IsolationForest(
                    n_estimators=120,
                    contamination=max(0.001, min(0.49, ISO_CONTAMINATION)),
                    random_state=42,
                    n_jobs=1,
                )
                model.fit(matrix)
                with self._lock:
                    self._model = model
                    self._last_fit = time.time()
            except Exception as exc:
                log.warning("IsolationForest fit failed: %s", exc)
            finally:
                with self._lock:
                    self._fit_inflight = False

        threading.Thread(target=_fit, daemon=True).start()

    def update_and_score(self, vec: np.ndarray) -> Tuple[float, bool, str]:
        now = time.time()
        with self._lock:
            self._buffer.append(vec.copy())
            if (
                len(self._buffer) >= ISO_WARMUP_SAMPLES
                and not self._fit_inflight
                and (self._model is None or now - self._last_fit >= ISO_REFIT_INTERVAL_SEC)
            ):
                self._fit_inflight = True
                matrix = np.vstack(self._buffer)
                self._fit_async(matrix)

            model = self._model

        if model is None:
            return 0.0, False, "warmup"

        try:
            x = vec.reshape(1, -1)
            raw = float(model.decision_function(x)[0])
            pred = int(model.predict(x)[0])
            score = float(1.0 / (1.0 + np.exp(4.0 * raw)))
            return score, pred == -1, "ok"
        except Exception as exc:
            log.warning("IsolationForest inference failed: %s", exc)
            return 0.0, False, "iforest_error"


class EnrichRequest(BaseModel):
    payload: Dict[str, Any]


_drain = DrainTemplateMiner(similarity_threshold=0.55)
_embed = EmbeddingEngine()
_iforest = IsolationScorer()
_freq = FrequencyTracker()
_milvus = MilvusVectorStore(
    enabled=MILVUS_ENABLED,
    host=MILVUS_HOST,
    port=MILVUS_PORT,
    collection_name=MILVUS_COLLECTION,
    vector_dim=EMBED_DIM + 4,
)


CLICKHOUSE_LOG_COLUMNS = [
    "timestamp",
    "trace_id",
    "span_id",
    "parent_span_id",
    "service_name",
    "service_version",
    "tenant_id",
    "severity_text",
    "severity",
    "severity_number",
    "category",
    "source_type",
    "signal_type",
    "status_code",
    "body",
    "error_class",
    "host_name",
    "environment",
    "deployment_id",
    "duration_ms",
    "pipeline_ts",
    "pii_masked",
    "ml_features",
    "anomaly_score",
    "is_anomalous",
    "anomaly_reason",
    "is_metric",
    "is_security_flag",
    "resource_flat",
    "aggregator_received_at",
]


def _parse_datetime_utc(value: Any) -> datetime:
    if isinstance(value, datetime):
        dt = value
    else:
        text = str(value or "").strip()
        if not text:
            return datetime.now(timezone.utc)
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(text)
        except Exception:
            return datetime.now(timezone.utc)

    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _clickhouse_log_row(event: Dict[str, Any]) -> List[Any]:
    return [
        _parse_datetime_utc(event.get("timestamp")),
        str(event.get("trace_id") or "none"),
        str(event.get("span_id") or "none"),
        str(event.get("parent_span_id") or "none"),
        str(event.get("service_name") or "unknown"),
        str(event.get("service_version") or ""),
        str(event.get("tenant_id") or "default"),
        str(event.get("severity_text") or event.get("severity") or "INFO"),
        str(event.get("severity") or event.get("severity_text") or "INFO"),
        int(_severity_num(event)),
        str(event.get("category") or "otel-application"),
        str(event.get("source_type") or "otel"),
        str(event.get("signal_type") or "log"),
        int(_safe_int(event.get("status_code"), 0)),
        str(event.get("body") or event.get("message") or ""),
        str(event.get("error_class") or ""),
        str(event.get("host_name") or ""),
        str(event.get("environment") or ""),
        str(event.get("deployment_id") or ""),
        float(_safe_float(event.get("duration_ms"), 0.0)),
        str(event.get("pipeline_ts") or ""),
        int(_safe_int(event.get("pii_masked"), 1)),
        str(event.get("ml_features") or "{}"),
        float(_safe_float(event.get("anomaly_score"), 0.0)),
        int(_safe_int(event.get("is_anomalous"), 0)),
        str(event.get("anomaly_reason") or ""),
        int(_safe_int(event.get("is_metric"), 0)),
        int(_safe_int(event.get("is_security_flag"), 0)),
        str(event.get("resource_flat") or "{}"),
        _parse_datetime_utc(event.get("aggregator_received_at")),
    ]


class ClickHouseLogStore:
    """Best-effort ClickHouse sink for enriched error logs."""

    def __init__(
        self,
        enabled: bool,
        host: str,
        port: int,
        username: str,
        password: str,
        database: str,
        table: str,
    ) -> None:
        self.enabled = bool(enabled)
        self.host = host
        self.port = int(port)
        self.username = username
        self.password = password
        self.database = database
        self.table = table

        self._lock = threading.Lock()
        self._client: Optional[Any] = None
        self._last_error = ""
        self._connected = False
        self._retry_interval_sec = 10.0
        self._next_retry_ts = 0.0

        if not self.enabled:
            log.info("ClickHouse log sink disabled via config.")
            return
        if not _CLICKHOUSE_AVAILABLE:
            self.enabled = False
            self._last_error = "clickhouse_connect_not_installed"
            log.warning("clickhouse-connect is unavailable; ClickHouse log sink disabled.")
            return

        try:
            self._connect()
        except Exception as exc:
            self._last_error = str(exc)
            self._next_retry_ts = time.time() + self._retry_interval_sec
            log.warning("ClickHouse startup connection failed (will retry lazily): %s", exc)

    def _connect(self) -> None:
        with self._lock:
            if self._client is not None:
                return
            assert clickhouse_connect is not None
            self._client = clickhouse_connect.get_client(
                host=self.host,
                port=self.port,
                username=self.username,
                password=self.password,
                database=self.database,
            )
            self._connected = True
            self._last_error = ""

    def store_error_log(self, event: Dict[str, Any]) -> bool:
        if not self.enabled:
            return False

        try:
            if self._client is None:
                now_ts = time.time()
                if now_ts < self._next_retry_ts:
                    return False
                self._connect()

            assert self._client is not None
            self._client.insert(
                table=self.table,
                data=[_clickhouse_log_row(event)],
                column_names=CLICKHOUSE_LOG_COLUMNS,
            )
            self._last_error = ""
            self._next_retry_ts = 0.0
            return True
        except Exception as exc:
            self._last_error = str(exc)
            self._client = None
            self._connected = False
            self._next_retry_ts = time.time() + self._retry_interval_sec
            log.warning("ClickHouse insert failed (fail-open): %s", exc)
            return False

    def health(self) -> Dict[str, Any]:
        return {
            "enabled": self.enabled,
            "connected": self._connected and self._client is not None,
            "database": self.database,
            "table": self.table,
            "last_error": self._last_error,
        }


_clickhouse = ClickHouseLogStore(
    enabled=CLICKHOUSE_ENABLED,
    host=CLICKHOUSE_HOST,
    port=CLICKHOUSE_PORT,
    username=CLICKHOUSE_USER,
    password=CLICKHOUSE_PASSWORD,
    database=CLICKHOUSE_DATABASE,
    table=CLICKHOUSE_LOG_TABLE,
)

class MLPredictor:
    def __init__(self, model_dir="/models"):
        self.model_dir = model_dir
        self.risk_model = None
        self.cause_model = None
        self.service_cause_model = None
        self.latency_model = None
        self.cause_encoder = None
        self.service_cause_encoder = None
        self.feature_importances = None
        self.load_models()

    def load_models(self):
        try:
            if os.path.exists(os.path.join(self.model_dir, "risk_model.pkl")):
                self.risk_model = joblib.load(os.path.join(self.model_dir, "risk_model.pkl"))
                self.cause_model = joblib.load(os.path.join(self.model_dir, "cause_model.pkl"))
                service_model_path = os.path.join(self.model_dir, "service_cause_model.pkl")
                if os.path.exists(service_model_path):
                    self.service_cause_model = joblib.load(service_model_path)
                self.latency_model = joblib.load(os.path.join(self.model_dir, "latency_model.pkl"))
                self.cause_encoder = joblib.load(os.path.join(self.model_dir, "cause_encoder.pkl"))
                service_encoder_path = os.path.join(self.model_dir, "service_cause_encoder.pkl")
                if os.path.exists(service_encoder_path):
                    self.service_cause_encoder = joblib.load(service_encoder_path)
                self.feature_importances = joblib.load(os.path.join(self.model_dir, "feature_importances.pkl"))
                log.info("Successfully loaded ML models from %s", self.model_dir)
        except Exception as e:
            log.error("Failed to load models: %s", e)

    def get_models(self):
        if self.risk_model is None:
            self.load_models()
        return (
            self.risk_model,
            self.cause_model,
            self.service_cause_model,
            self.latency_model,
            self.cause_encoder,
            self.service_cause_encoder,
        )

_ml_predictor = MLPredictor()

def extract_feature_vector(payload: Dict[str, Any]) -> List[float]:
    vol = payload.get("volume_features", {})
    rate = payload.get("rate_features", {})
    lat = payload.get("latency_features", {})
    gc = payload.get("gc_features", {})
    dep = payload.get("dependency_features", {})
    dist = payload.get("distribution_features", {})
    cats = payload.get("category_distribution", {})
    sec = payload.get("security_features", {})

    features = []
    # Volume (4)
    features.append(float(vol.get("event_count", 0)))
    features.append(float(vol.get("error_count", 0)))
    features.append(float(vol.get("warn_count", 0)))
    features.append(float(vol.get("trace_count_distinct", 0)))
    # Rate (4)
    features.append(float(rate.get("error_rate", 0.0)))
    features.append(float(rate.get("error_velocity", 0.0)))
    features.append(float(rate.get("stack_trace_ratio", 0.0)))
    features.append(float(rate.get("server_error_rate", 0.0)))
    # Latency (5)
    features.append(float(lat.get("latency_avg_ms", 0.0)))
    features.append(float(lat.get("latency_p50_ms", 0.0)))
    features.append(float(lat.get("latency_p95_ms", 0.0)))
    features.append(float(lat.get("latency_p99_ms", 0.0)))
    features.append(float(lat.get("latency_p99_p50_ratio", 1.0)))
    # GC (3)
    features.append(float(gc.get("gc_event_count", 0)))
    features.append(float(gc.get("gc_pause_max_ms", 0.0)))
    features.append(float(gc.get("gc_pause_avg_ms", 0.0)))
    # Dependency (3)
    features.append(float(dep.get("connection_failure_count", 0)))
    features.append(float(dep.get("connection_wait_avg_ms", 0.0)))
    features.append(float(dep.get("retry_total", 0)))
    # Distribution (4)
    features.append(float(dist.get("severity_entropy", 1.0)))
    features.append(float(dist.get("exception_type_cardinality", 0)))
    features.append(float(dist.get("log_body_size_avg_bytes", 0.0)))
    features.append(float(dist.get("log_body_size_p95_bytes", 0.0)))
    # Category distribution (17)
    CATEGORY_NAMES = [
        "gc_event", "oom_error", "connection_timeout", "connection_refused",
        "connection_pool_wait", "db_query_error", "auth_failure", "permission_denied",
        "http_client_error", "http_server_error", "thread_pool_exhaustion",
        "circuit_breaker_open", "retry_exhausted", "stack_trace",
        "startup_shutdown", "health_check", "normal_operation"
    ]
    for c in CATEGORY_NAMES:
        features.append(float(cats.get(c, 0.0)))
    # Security (1)
    features.append(float(sec.get("security_event_count", 0)))

    # Semantic Embedding (8) fallback
    for _ in range(8):
        features.append(0.0)

    return features

def _safe_event_defaults(event: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(event)
    out.setdefault("tenant_id", "default")
    out.setdefault("service_name", "unknown")
    out.setdefault("severity_text", "INFO")
    out.setdefault("severity", str(out.get("severity_text", "INFO")).upper())
    out.setdefault("severity_number", _severity_num(out))
    out.setdefault("category", "otel-application")
    out.setdefault("source_type", "otel")
    out.setdefault("signal_type", "log")
    out.setdefault("status_code", 0)
    out.setdefault("error_class", "")
    out.setdefault("duration_ms", -1.0)
    out.setdefault("pii_masked", 1)
    out.setdefault("is_metric", 0)
    out.setdefault("is_security_flag", 0)
    out.setdefault("resource_flat", "{}")
    out.setdefault("aggregator_received_at", time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()))
    out.setdefault("anomaly_reason", "")
    return out


def _fail_open(event: Dict[str, Any], reason: str) -> Dict[str, Any]:
    out = _safe_event_defaults(event)
    ml_features = {
        "template_id": "",
        "embedding": [0.0] * EMBED_DIM,
        "latency_ms": _safe_float(out.get("duration_ms"), 0.0),
        "http_status": _safe_int(out.get("status_code"), 0),
        "severity_num": _severity_num(out),
        "is_error": _severity_num(out) >= 17,
        "model_status": "fail_open",
        "fail_open_reason": reason,
    }
    out["ml_features"] = json.dumps(ml_features, separators=(",", ":"))
    out["anomaly_score"] = 0.0
    out["is_anomalous"] = 0
    out["anomaly_reason"] = ""
    return out


def _fused_vector(embedding: np.ndarray, event: Dict[str, Any]) -> np.ndarray:
    latency_ms = max(0.0, _safe_float(event.get("duration_ms"), 0.0))
    http_status = max(0.0, float(_safe_int(event.get("status_code"), 0)))
    severity_num = float(_severity_num(event))
    is_error = 1.0 if (severity_num >= 17.0 or http_status >= 500.0) else 0.0

    # Light normalization to keep fused dimensions numerically stable.
    tail = np.array(
        [
            min(latency_ms / 10000.0, 5.0),
            min(http_status / 600.0, 2.0),
            min(severity_num / 24.0, 2.0),
            is_error,
        ],
        dtype=np.float32,
    )
    return np.concatenate([embedding.astype(np.float32), tail], axis=0)


def enrich_log_event(event: Dict[str, Any]) -> Dict[str, Any]:
    started = time.perf_counter()
    try:
        safe_event = _safe_event_defaults(event)
        normalized = normalize_log(safe_event)
        template = _drain.add_log_message(normalized)
        template_id = _template_id(template)

        embedding = np.asarray(_embed.embed(template), dtype=np.float32)
        if embedding.shape[0] != EMBED_DIM:
            return _fail_open(safe_event, "embedding_dimension_mismatch")

        vec = _fused_vector(embedding, safe_event)
        iso_score, iso_flag, iso_status = _iforest.update_and_score(vec)
        z_score, z_flag = _freq.update(template_id, time.time())

        freq_score = float(max(0.0, min(1.0, (z_score - 2.0) / 4.0)))
        anomaly_score = float(max(iso_score, freq_score))
        is_anomalous = bool(iso_flag or z_flag)
        if iso_status != "ok" and not z_flag:
            anomaly_score = 0.0
            is_anomalous = False

        elapsed_ms = (time.perf_counter() - started) * 1000.0
        if elapsed_ms > MAX_STAGE_MS:
            return _fail_open(safe_event, "stage_timeout")

        severity_num = _severity_num(safe_event)
        ml_features = {
            "template_id": template_id,
            "template": template,
            "embedding": embedding.tolist(),
            "latency_ms": max(0.0, _safe_float(safe_event.get("duration_ms"), 0.0)),
            "http_status": _safe_int(safe_event.get("status_code"), 0),
            "severity_num": severity_num,
            "is_error": severity_num >= 17,
            "frequency_zscore": round(float(z_score), 5),
            "embedding_backend": _embed.backend,
            "model_status": iso_status,
        }
        vector_stored = _milvus.store_vector(
            tenant_id=str(safe_event.get("tenant_id") or "default"),
            service_name=str(safe_event.get("service_name") or "unknown"),
            trace_id=str(safe_event.get("trace_id") or "none"),
            template_id=template_id,
            event_ts_ms=int(time.time() * 1000),
            vector=vec.tolist(),
        )
        ml_features["vector_store"] = "milvus"
        ml_features["vector_store_status"] = "stored" if vector_stored else "failed_or_disabled"

        out = dict(safe_event)
        out["ml_features"] = json.dumps(ml_features, separators=(",", ":"))
        out["anomaly_score"] = round(anomaly_score, 6)
        out["is_anomalous"] = 1 if is_anomalous else 0
        if is_anomalous:
            reasons = []
            if iso_flag:
                reasons.append("isolation_forest")
            if z_flag:
                reasons.append("frequency_zscore")
            out["anomaly_reason"] = "+".join(reasons)
        else:
            out["anomaly_reason"] = ""

        if _severity_num(out) >= 17 or _safe_int(out.get("status_code"), 0) >= 500:
            _clickhouse.store_error_log(out)

        return out
    except Exception as exc:
        log.warning("ML enrichment failure; fail-open fallback (%s)", exc)
        return _fail_open(event, "unexpected_error")

@asynccontextmanager
async def lifespan(app: FastAPI):
    log.info("ML service started. embedding_backend=%s", _embed.backend)
    yield
    log.info("ML service stopped")


app = FastAPI(
    title="IDOP ML Enrichment Service",
    version="3.0.0",
    description="Async fail-open log enrichment with Drain + MiniLM + IsolationForest",
    lifespan=lifespan,
)


@app.post("/enrich-log")
async def enrich_log(req: EnrichRequest) -> Dict[str, Any]:
    return enrich_log_event(req.payload)

from fastapi import Body

@app.post("/predict")
async def predict_compat(payload: Dict[str, Any] = Body(...)) -> Dict[str, Any]:
    tenant_id = str(payload.get("tenant_id") or "default")
    service_name = str(payload.get("service_name") or "unknown")
    window_start = _safe_int(payload.get("window_start_epoch_ms"), int(time.time() * 1000))
    window_end = _safe_int(payload.get("window_end_epoch_ms"), window_start)

    risk_model, cause_model, service_cause_model, latency_model, cause_encoder, service_cause_encoder = _ml_predictor.get_models()
    if risk_model is None or cause_model is None or latency_model is None or cause_encoder is None:
        # Fallback to fail-open
        return {
            "prediction_id": str(uuid.uuid4()),
            "tenant_id": tenant_id,
            "service_name": service_name,
            "window_start_epoch_ms": window_start,
            "window_end_epoch_ms": window_end,
            "predicted_at_epoch_ms": int(time.time() * 1000),
            "risk_score": 0.0,
            "risk_level": "low",
            "predicted_class": "normal",
            "root_cause_service": "unknown",
            "class_confidence": 0.0,
            "root_cause_service_confidence": 0.0,
            "latency_forecast_ms": 0.0,
            "slo_breach": False,
            "slo_breach_risk": 0.0,
            "top_features": {},
            "model_version": "fail_open_no_models",
            "inference_succeeded": False,
            "error_message": "models_not_loaded",
        }

    try:
        vec = extract_feature_vector(payload)
        X = np.array([vec], dtype=np.float32)
        
        # Risk (Binary)
        risk_score = float(risk_model.predict_proba(X)[0, 1])
        risk_level = "high" if risk_score > 0.8 else "medium" if risk_score > 0.5 else "low"
        
        # Cause (Multiclass)
        cause_pred = cause_model.predict(X)[0]
        cause_probs = cause_model.predict_proba(X)[0]
        class_confidence = float(np.max(cause_probs))
        predicted_class = cause_encoder.inverse_transform([cause_pred])[0]

        # Service root cause (Multiclass)
        root_cause_service = "unknown"
        root_cause_service_confidence = 0.0
        if service_cause_model is not None and service_cause_encoder is not None:
            service_pred = service_cause_model.predict(X)[0]
            service_probs = service_cause_model.predict_proba(X)[0]
            root_cause_service_confidence = float(np.max(service_probs))
            root_cause_service = service_cause_encoder.inverse_transform([service_pred])[0]
        
        # Latency (Regression)
        latency_forecast = float(latency_model.predict(X)[0])

        return {
            "prediction_id": str(uuid.uuid4()),
            "tenant_id": tenant_id,
            "service_name": service_name,
            "window_start_epoch_ms": window_start,
            "window_end_epoch_ms": window_end,
            "predicted_at_epoch_ms": int(time.time() * 1000),
            "risk_score": risk_score,
            "risk_level": risk_level,
            "predicted_class": predicted_class,
            "root_cause_service": root_cause_service,
            "class_confidence": class_confidence,
            "root_cause_service_confidence": root_cause_service_confidence,
            "latency_forecast_ms": latency_forecast,
            "slo_breach": latency_forecast > 1000,
            "slo_breach_risk": risk_score,
            "top_features": _ml_predictor.feature_importances or {},
            "model_version": "lightgbm-v2",
            "inference_succeeded": True,
            "error_message": "",
        }
    except Exception as e:
        log.error("Inference failed: %s", e)
        return {
            "prediction_id": str(uuid.uuid4()),
            "tenant_id": tenant_id,
            "service_name": service_name,
            "window_start_epoch_ms": window_start,
            "window_end_epoch_ms": window_end,
            "predicted_at_epoch_ms": int(time.time() * 1000),
            "risk_score": 0.0,
            "risk_level": "low",
            "predicted_class": "normal",
            "root_cause_service": "unknown",
            "class_confidence": 0.0,
            "root_cause_service_confidence": 0.0,
            "latency_forecast_ms": 0.0,
            "slo_breach": False,
            "slo_breach_risk": 0.0,
            "top_features": {},
            "model_version": "fail_open_error",
            "inference_succeeded": False,
            "error_message": str(e),
        }


@app.post("/train")
async def train_now() -> Dict[str, Any]:
    # Manual trigger to force model warmup fitting from buffered vectors.
    with _iforest._lock:
        if len(_iforest._buffer) < max(16, ISO_WARMUP_SAMPLES // 4):
            return {
                "status": "skipped",
                "reason": "insufficient_buffer",
                "buffer_size": len(_iforest._buffer),
            }
        if _iforest._fit_inflight:
            return {"status": "in_progress"}
        _iforest._fit_inflight = True
        matrix = np.vstack(_iforest._buffer)
    _iforest._fit_async(matrix)
    return {"status": "started", "buffer_size": int(matrix.shape[0])}


@app.get("/health")
async def health() -> Dict[str, Any]:
    with _iforest._lock:
        model_ready = _iforest._model is not None
        warmup = len(_iforest._buffer)
    vector_store = _milvus.health()
    return {
        "status": "healthy",
        "embedding_backend": _embed.backend,
        "model_ready": model_ready,
        "warmup_samples": warmup,
        "embedding_dim": EMBED_DIM,
        "max_stage_ms": MAX_STAGE_MS,
        "vector_store": vector_store,
    }


@app.get("/model-info")
async def model_info() -> Dict[str, Any]:
    with _iforest._lock:
        model_ready = _iforest._model is not None
        last_fit = _iforest._last_fit
    vector_store = _milvus.health()
    return {
        "embedding_model": EMBEDDING_MODEL_NAME,
        "embedding_backend": _embed.backend,
        "embedding_dim": EMBED_DIM,
        "drain_algorithm": "streaming_drain",
        "anomaly_model": "isolation_forest",
        "model_ready": model_ready,
        "last_fit_epoch_sec": last_fit,
        "fail_open": True,
        "vector_store": vector_store,
    }
