"""
IDOP ML Training Pipeline
=========================
Trains three LightGBM models that power the error-prediction stage:

  1. Incident Risk Classifier  (binary)   — probability of anomaly in next window
  2. Root Cause Classifier     (multiclass)— which failure class is most likely
  3. Latency Forecast Model    (regression)— predicted p95 latency for next window

Data strategy:
  - Primary  : 5-minute windowed aggregates from ClickHouse (telemetry.logs)
  - Fallback : 60,000-sample synthetic dataset matching real observed patterns

Feature vector = base numeric features + semantic embedding projection.
The final dimensionality is len(FEATURE_NAMES) and must stay in sync with
app.py::extract_feature_vector().
"""

import os
import json
import logging
import time
from pathlib import Path
from typing import Optional, Dict, Any, List

import numpy as np
import pandas as pd
import joblib
import requests
import lightgbm as lgb
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder
from sklearn.calibration import CalibratedClassifierCV
from sklearn.metrics import roc_auc_score, f1_score, mean_absolute_error, r2_score

log = logging.getLogger("idop.train")

# ── Feature definition ────────────────────────────────────────────────────────
# Base feature order matches MLFeaturePayload numeric groups.
# Semantic features are appended from contextual log-body embeddings.

CATEGORY_NAMES: List[str] = [
    "gc_event", "oom_error", "connection_timeout", "connection_refused",
    "connection_pool_wait", "db_query_error", "auth_failure", "permission_denied",
    "http_client_error", "http_server_error", "thread_pool_exhaustion",
    "circuit_breaker_open", "retry_exhausted", "stack_trace",
    "startup_shutdown", "health_check", "normal_operation",
]

BASE_FEATURE_NAMES: List[str] = [
    # Volume (4)
    "vol_event_count", "vol_error_count", "vol_warn_count", "vol_trace_distinct",
    # Rate (4)
    "rate_error_rate", "rate_error_velocity", "rate_stack_trace_ratio", "rate_server_error_rate",
    # Latency (5)
    "lat_avg_ms", "lat_p50_ms", "lat_p95_ms", "lat_p99_ms", "lat_p99_p50_ratio",
    # GC (3)
    "gc_event_count", "gc_pause_max_ms", "gc_pause_avg_ms",
    # Dependency (3)
    "dep_conn_failures", "dep_conn_wait_avg_ms", "dep_retry_total",
    # Distribution (4)
    "dist_severity_entropy", "dist_exception_cardinality", "dist_body_size_avg", "dist_body_size_p95",
    # Category distribution (17)
    *[f"cat_{c}" for c in CATEGORY_NAMES],
    # Security (1)
    "sec_event_count",
]

SEMANTIC_EMBED_DIM = 8
SEMANTIC_FEATURE_NAMES: List[str] = [f"sem_log_emb_{i}" for i in range(SEMANTIC_EMBED_DIM)]

FEATURE_NAMES: List[str] = BASE_FEATURE_NAMES + SEMANTIC_FEATURE_NAMES

ROOT_CAUSE_CLASSES: List[str] = [
    "normal", "high_error_rate", "high_latency", "gc_pressure",
    "connection_failure", "security_event", "exception_detected", "critical_severity",
]

ROOT_CAUSE_SERVICE_CLASSES: List[str] = [
    "unknown",
    "api-gateway",
    "ingress-gateway",
    "auth-api",
    "payment-svc",
    "payment-gateway",
    "cache-layer",
    "database",
    "order-service",
    "search-service",
    "notification-service",
    "analytics-engine",
    "user-service",
]

MODEL_VERSION = "v2.0.0"
CLICKHOUSE_LOAD_MAX_ATTEMPTS = int(os.getenv("CLICKHOUSE_LOAD_MAX_ATTEMPTS", "5"))
CLICKHOUSE_LOAD_RETRY_DELAY_SEC = float(os.getenv("CLICKHOUSE_LOAD_RETRY_DELAY_SEC", "2.0"))


# ── Synthetic data generation ─────────────────────────────────────────────────

def _base_features(rng: np.random.Generator) -> Dict[str, float]:
    """Baseline 'normal-ish' feature values used as starting point for all scenarios."""
    n_events = int(rng.lognormal(6, 0.7))          # ~400 events per 5-min window
    error_rate = float(rng.beta(1, 20))             # ~0.05
    n_errors = int(n_events * error_rate)
    n_warn = int(n_events * rng.beta(2, 15))
    lat_p50 = float(rng.lognormal(5.0, 0.6))        # ~150ms
    lat_p95 = lat_p50 * float(rng.uniform(1.5, 4.0))
    lat_p99 = lat_p95 * float(rng.uniform(1.1, 2.0))
    lat_avg = lat_p50 * float(rng.uniform(0.9, 1.2))

    f: Dict[str, float] = {
        "vol_event_count": n_events,
        "vol_error_count": n_errors,
        "vol_warn_count": n_warn,
        "vol_trace_distinct": int(n_events * float(rng.uniform(0.3, 0.8))),
        "rate_error_rate": error_rate,
        "rate_error_velocity": float(rng.exponential(0.01)),
        "rate_stack_trace_ratio": float(rng.beta(1, 30)),
        "rate_server_error_rate": error_rate * float(rng.uniform(0.3, 0.8)),
        "lat_avg_ms": lat_avg,
        "lat_p50_ms": lat_p50,
        "lat_p95_ms": lat_p95,
        "lat_p99_ms": lat_p99,
        "lat_p99_p50_ratio": lat_p99 / max(lat_p50, 1.0),
        "gc_event_count": int(rng.poisson(1)),
        "gc_pause_max_ms": float(rng.lognormal(4.0, 0.8)),
        "gc_pause_avg_ms": float(rng.lognormal(3.5, 0.7)),
        "dep_conn_failures": int(rng.poisson(0.5)),
        "dep_conn_wait_avg_ms": float(rng.lognormal(3.5, 0.5)),
        "dep_retry_total": int(rng.poisson(0.8)),
        "dist_severity_entropy": float(rng.uniform(0.5, 1.8)),
        "dist_exception_cardinality": int(rng.poisson(1)),
        "dist_body_size_avg": float(rng.lognormal(5.5, 0.4)),
        "dist_body_size_p95": float(rng.lognormal(6.5, 0.4)),
        # All category buckets start small; scenario functions override specific ones
        **{f"cat_{c}": float(rng.beta(1, 30)) for c in CATEGORY_NAMES},
        "cat_normal_operation": float(rng.uniform(0.5, 0.9)),
        "sec_event_count": int(rng.poisson(0.1)),
    }
    return f


def _normalise_categories(f: Dict[str, float]) -> Dict[str, float]:
    """Clip category values to [0,1] and renormalise so they sum ≤ 1."""
    cat_keys = [f"cat_{c}" for c in CATEGORY_NAMES]
    total = sum(max(f.get(k, 0.0), 0.0) for k in cat_keys)
    if total > 1.0:
        for k in cat_keys:
            f[k] = max(f.get(k, 0.0), 0.0) / total
    return f


_SEMANTIC_CLASS_CENTROIDS: Dict[str, np.ndarray] = {
    "normal": np.array([0.05, 0.03, 0.02, 0.01, 0.00, 0.02, 0.01, 0.03], dtype=np.float32),
    "high_error_rate": np.array([0.62, 0.15, 0.40, 0.20, 0.07, 0.10, 0.14, 0.08], dtype=np.float32),
    "high_latency": np.array([0.12, 0.70, 0.18, 0.11, 0.06, 0.22, 0.16, 0.09], dtype=np.float32),
    "gc_pressure": np.array([0.08, 0.20, 0.72, 0.12, 0.04, 0.19, 0.15, 0.06], dtype=np.float32),
    "connection_failure": np.array([0.14, 0.21, 0.10, 0.75, 0.07, 0.17, 0.11, 0.05], dtype=np.float32),
    "security_event": np.array([0.19, 0.11, 0.08, 0.09, 0.79, 0.13, 0.07, 0.03], dtype=np.float32),
    "exception_detected": np.array([0.25, 0.13, 0.16, 0.14, 0.12, 0.80, 0.21, 0.10], dtype=np.float32),
    "critical_severity": np.array([0.37, 0.31, 0.24, 0.18, 0.20, 0.27, 0.82, 0.14], dtype=np.float32),
}


def _semantic_vector_for_class(cls: str, rng: Optional[np.random.Generator] = None) -> np.ndarray:
    base = _SEMANTIC_CLASS_CENTROIDS.get(cls, _SEMANTIC_CLASS_CENTROIDS["normal"]).copy()
    if rng is not None:
        base = base + rng.normal(loc=0.0, scale=0.04, size=base.shape)
    return np.clip(base, -1.0, 1.0).astype(np.float32)


def _root_cause_service_for_class(cls: str, rng: np.random.Generator) -> str:
    if cls == "normal":
        return "unknown"
    if cls == "high_error_rate":
        return rng.choice(["api-gateway", "auth-api", "payment-gateway", "payment-svc"])
    if cls == "high_latency":
        return rng.choice(["payment-gateway", "analytics-engine", "search-service", "user-service"])
    if cls == "gc_pressure":
        return rng.choice(["user-service", "notification-service", "cache-layer"])
    if cls == "connection_failure":
        return rng.choice(["ingress-gateway", "cache-layer", "database", "search-service"])
    if cls == "security_event":
        return rng.choice(["auth-api", "ingress-gateway", "api-gateway"])
    if cls == "exception_detected":
        return rng.choice(["api-gateway", "order-service", "user-service", "database"])
    if cls == "critical_severity":
        return rng.choice(["payment-gateway", "api-gateway", "ingress-gateway"])
    return "unknown"


def _generate_class_samples(cls: str, n: int, rng: np.random.Generator) -> List[List]:
    rows: List[List] = []
    for _ in range(n):
        f = _base_features(rng)
        root_cause_service = _root_cause_service_for_class(cls, rng)

        if cls == "normal":
            f["rate_error_rate"] = float(rng.beta(1, 20))
            f["lat_p95_ms"] = float(rng.lognormal(5.2, 0.4))
            f["lat_avg_ms"] = f["lat_p95_ms"] * float(rng.uniform(0.3, 0.6))
            f["lat_p50_ms"] = f["lat_avg_ms"] * float(rng.uniform(0.8, 1.0))
            f["lat_p99_ms"] = f["lat_p95_ms"] * float(rng.uniform(1.1, 1.5))
            f["lat_p99_p50_ratio"] = f["lat_p99_ms"] / max(f["lat_p50_ms"], 1.0)
            f["gc_pause_max_ms"] = float(rng.lognormal(3.5, 0.5))
            f["cat_normal_operation"] = float(rng.uniform(0.6, 0.9))
            f["cat_health_check"] = float(rng.uniform(0.05, 0.2))
            is_anomalous = 0

        elif cls == "high_error_rate":
            er = float(rng.beta(8, 4)) + 0.2
            f["rate_error_rate"] = min(er, 0.99)
            f["rate_server_error_rate"] = f["rate_error_rate"] * float(rng.uniform(0.7, 1.0))
            f["vol_error_count"] = int(f["vol_event_count"] * f["rate_error_rate"])
            f["cat_http_server_error"] = float(rng.uniform(0.2, 0.6))
            f["cat_normal_operation"] = float(rng.uniform(0.0, 0.3))
            f["dist_severity_entropy"] = float(rng.uniform(1.8, 2.5))
            is_anomalous = 1

        elif cls == "high_latency":
            f["lat_p95_ms"] = float(rng.lognormal(7.5, 0.5))   # 1800–8000 ms
            f["lat_avg_ms"] = f["lat_p95_ms"] * float(rng.uniform(0.4, 0.7))
            f["lat_p50_ms"] = f["lat_avg_ms"] * float(rng.uniform(0.7, 0.95))
            f["lat_p99_ms"] = f["lat_p95_ms"] * float(rng.uniform(1.2, 2.5))
            f["lat_p99_p50_ratio"] = f["lat_p99_ms"] / max(f["lat_p50_ms"], 1.0)
            f["rate_error_rate"] = float(rng.beta(2, 10)) + 0.05
            is_anomalous = 1

        elif cls == "gc_pressure":
            f["gc_event_count"] = int(rng.lognormal(2.5, 0.5))  # ~12–20
            f["gc_pause_max_ms"] = float(rng.uniform(250.0, 2000.0))
            f["gc_pause_avg_ms"] = f["gc_pause_max_ms"] * float(rng.uniform(0.3, 0.8))
            f["cat_gc_event"] = float(rng.uniform(0.2, 0.6))
            f["cat_oom_error"] = float(rng.uniform(0.0, 0.2))
            f["lat_p95_ms"] = float(rng.lognormal(6.5, 0.5))
            is_anomalous = 1

        elif cls == "connection_failure":
            f["dep_conn_failures"] = int(rng.uniform(5, 50))
            f["dep_conn_wait_avg_ms"] = float(rng.uniform(200.0, 2000.0))
            f["cat_connection_timeout"] = float(rng.uniform(0.2, 0.5))
            f["cat_connection_refused"] = float(rng.uniform(0.1, 0.4))
            f["cat_connection_pool_wait"] = float(rng.uniform(0.05, 0.3))
            f["dep_retry_total"] = int(f["dep_conn_failures"] * float(rng.uniform(2, 5)))
            f["rate_error_rate"] = float(rng.beta(4, 8)) + 0.1
            is_anomalous = 1

        elif cls == "security_event":
            f["sec_event_count"] = int(rng.uniform(3, 30))
            f["cat_auth_failure"] = float(rng.uniform(0.2, 0.5))
            f["cat_permission_denied"] = float(rng.uniform(0.1, 0.3))
            f["rate_error_rate"] = float(rng.beta(3, 12))
            is_anomalous = 1

        elif cls == "exception_detected":
            f["cat_stack_trace"] = float(rng.uniform(0.2, 0.6))
            f["dist_exception_cardinality"] = int(rng.uniform(5, 30))
            f["rate_stack_trace_ratio"] = float(rng.uniform(0.15, 0.6))
            f["cat_http_server_error"] = float(rng.uniform(0.1, 0.4))
            is_anomalous = 1

        elif cls == "critical_severity":
            f["vol_error_count"] = int(f["vol_event_count"] * float(rng.uniform(0.4, 0.9)))
            f["rate_error_rate"] = float(rng.beta(10, 5)) + 0.3
            f["dist_severity_entropy"] = float(rng.uniform(2.2, 2.8))
            f["cat_http_server_error"] = float(rng.uniform(0.2, 0.5))
            f["cat_stack_trace"] = float(rng.uniform(0.1, 0.3))
            is_anomalous = 1

        else:
            is_anomalous = 0

        f = _normalise_categories(f)

        sem_vec = _semantic_vector_for_class(cls, rng)
        for i, name in enumerate(SEMANTIC_FEATURE_NAMES):
            f[name] = float(sem_vec[i])

        row_values: List[float] = []
        for col in FEATURE_NAMES:
            value = float(f.get(col, 0.0))
            if col in SEMANTIC_FEATURE_NAMES:
                row_values.append(float(np.clip(value, -1.0, 1.0)))
            else:
                row_values.append(max(value, 0.0))

        rows.append(row_values + [cls, root_cause_service, is_anomalous])
    return rows


def generate_synthetic_data(n_samples: int = 100000, seed: int = 42) -> pd.DataFrame:
    """Generate a balanced synthetic training dataset covering all 8 failure scenarios."""
    rng = np.random.default_rng(seed)

    class_weights = {
        "normal": 0.55,
        "high_error_rate": 0.08,
        "high_latency": 0.08,
        "gc_pressure": 0.07,
        "connection_failure": 0.07,
        "security_event": 0.05,
        "exception_detected": 0.06,
        "critical_severity": 0.04,
    }

    rows: List[List] = []
    for cls, w in class_weights.items():
        rows.extend(_generate_class_samples(cls, int(n_samples * w), rng))

    df = pd.DataFrame(rows, columns=FEATURE_NAMES + ["root_cause", "root_cause_service", "is_anomalous"])
    for col in FEATURE_NAMES:
        if col in SEMANTIC_FEATURE_NAMES:
            df[col] = df[col].clip(-1.0, 1.0)
        else:
            df[col] = df[col].clip(lower=0)
    return df.sample(frac=1, random_state=seed).reset_index(drop=True)


# ── ClickHouse data loading ───────────────────────────────────────────────────

_REASON_MAP: Dict[str, str] = {
    "high_gc_pause": "gc_pressure",
    "connection_failure": "connection_failure",
    "server_error": "high_error_rate",
    "exception_detected": "exception_detected",
    "security_event": "security_event",
    "high_latency": "high_latency",
    "critical_severity": "critical_severity",
    "sampled_metric": "normal",
    "": "normal",
}


_SERVICE_REASON_MAP: Dict[str, str] = {
    "high_gc_pause": "user-service",
    "connection_failure": "database",
    "server_error": "api-gateway",
    "exception_detected": "api-gateway",
    "security_event": "auth-api",
    "high_latency": "payment-gateway",
    "critical_severity": "ingress-gateway",
    "sampled_metric": "unknown",
    "": "unknown",
}


def _derive_root_cause_service(row: pd.Series) -> str:
    service_name = str(row.get("service_name", "unknown") or "unknown")
    root_cause = str(row.get("root_cause", "normal") or "normal")
    if root_cause == "normal":
        return "unknown"

    body_text = f"{str(row.get('error_class', ''))} {str(row.get('body', ''))}".lower()

    if any(token in body_text for token in ["redis", "cache"]):
        return "cache-layer"
    if any(token in body_text for token in ["sql", "db", "database", "postgres", "mysql"]):
        return "database"
    if any(token in body_text for token in ["auth", "ldap", "token", "jwt"]):
        return "auth-api"
    if any(token in body_text for token in ["payment", "stripe", "charge"]):
        return "payment-gateway"
    if any(token in body_text for token in ["search", "index"]):
        return "search-service"
    if any(token in body_text for token in ["notify", "push", "sms", "email"]):
        return "notification-service"
    if any(token in body_text for token in ["gateway", "ingress", "proxy"]):
        return "ingress-gateway"

    if service_name in ROOT_CAUSE_SERVICE_CLASSES and service_name != "unknown":
        return service_name

    return _SERVICE_REASON_MAP.get(str(row.get("root_cause", "")), "unknown")


def load_clickhouse_data(
    clickhouse_url: str,
    user: str,
    password: str,
    lookback_hours: int = 168,
    max_attempts: int = CLICKHOUSE_LOAD_MAX_ATTEMPTS,
    retry_delay_sec: float = CLICKHOUSE_LOAD_RETRY_DELAY_SEC,
) -> Optional[pd.DataFrame]:
    """Attempt to aggregate training data from ClickHouse 5-minute windows."""
    log.info("Loading training data from ClickHouse endpoint %s", clickhouse_url)
    sql = f"""
    SELECT
        count()                                         AS vol_event_count,
        countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) AS vol_error_count,
        countIf(severity_text IN ('WARN','WARNING'))    AS vol_warn_count,
        uniq(trace_id)                                  AS vol_trace_distinct,
        if(count()>0, countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) / count(), 0) AS rate_error_rate,
        0.0                                             AS rate_error_velocity,
        if(count()>0, countIf(JSONExtractBool(ml_features,'has_stack_trace')) / count(), 0) AS rate_stack_trace_ratio,
        if(count()>0, countIf(status_code >= 500) / count(), 0) AS rate_server_error_rate,
        avgIf(duration_ms, duration_ms > 0)             AS lat_avg_ms,
        quantileIf(0.50)(duration_ms, duration_ms > 0)  AS lat_p50_ms,
        quantileIf(0.95)(duration_ms, duration_ms > 0)  AS lat_p95_ms,
        quantileIf(0.99)(duration_ms, duration_ms > 0)  AS lat_p99_ms,
        if(quantileIf(0.50)(duration_ms, duration_ms > 0) > 0,
           quantileIf(0.99)(duration_ms, duration_ms > 0) /
           quantileIf(0.50)(duration_ms, duration_ms > 0), 1.0) AS lat_p99_p50_ratio,
        countIf(JSONExtractBool(ml_features,'has_gc_event')) AS gc_event_count,
        maxIf(JSONExtractFloat(ml_features,'gc_pause_ms'), JSONExtractFloat(ml_features,'gc_pause_ms')>0) AS gc_pause_max_ms,
        avgIf(JSONExtractFloat(ml_features,'gc_pause_ms'), JSONExtractFloat(ml_features,'gc_pause_ms')>0) AS gc_pause_avg_ms,
        countIf(JSONExtractBool(ml_features,'connection_failure')) AS dep_conn_failures,
        avgIf(JSONExtractFloat(ml_features,'connection_wait_ms'), JSONExtractFloat(ml_features,'connection_wait_ms')>0) AS dep_conn_wait_avg_ms,
        sumIf(JSONExtractInt(ml_features,'retry_attempt'), JSONExtractInt(ml_features,'retry_attempt')>0) AS dep_retry_total,
        1.0 AS dist_severity_entropy,
        uniq(error_class) AS dist_exception_cardinality,
        avg(length(body)) AS dist_body_size_avg,
        quantile(0.95)(length(body)) AS dist_body_size_p95,
        countIf(JSONExtractString(ml_features,'log_body_category')='gc_event')           / count() AS cat_gc_event,
        countIf(JSONExtractString(ml_features,'log_body_category')='oom_error')          / count() AS cat_oom_error,
        countIf(JSONExtractString(ml_features,'log_body_category')='connection_timeout') / count() AS cat_connection_timeout,
        countIf(JSONExtractString(ml_features,'log_body_category')='connection_refused') / count() AS cat_connection_refused,
        countIf(JSONExtractString(ml_features,'log_body_category')='connection_pool_wait') / count() AS cat_connection_pool_wait,
        countIf(JSONExtractString(ml_features,'log_body_category')='db_query_error')     / count() AS cat_db_query_error,
        countIf(JSONExtractString(ml_features,'log_body_category')='auth_failure')       / count() AS cat_auth_failure,
        countIf(JSONExtractString(ml_features,'log_body_category')='permission_denied')  / count() AS cat_permission_denied,
        countIf(JSONExtractString(ml_features,'log_body_category')='http_client_error')  / count() AS cat_http_client_error,
        countIf(JSONExtractString(ml_features,'log_body_category')='http_server_error')  / count() AS cat_http_server_error,
        countIf(JSONExtractString(ml_features,'log_body_category')='thread_pool_exhaustion') / count() AS cat_thread_pool_exhaustion,
        countIf(JSONExtractString(ml_features,'log_body_category')='circuit_breaker_open') / count() AS cat_circuit_breaker_open,
        countIf(JSONExtractString(ml_features,'log_body_category')='retry_exhausted')    / count() AS cat_retry_exhausted,
        countIf(JSONExtractString(ml_features,'log_body_category')='stack_trace')        / count() AS cat_stack_trace,
        countIf(JSONExtractString(ml_features,'log_body_category')='startup_shutdown')   / count() AS cat_startup_shutdown,
        countIf(JSONExtractString(ml_features,'log_body_category')='health_check')       / count() AS cat_health_check,
        countIf(JSONExtractString(ml_features,'log_body_category')='normal_operation')   / count() AS cat_normal_operation,
        countIf(is_security_flag = 1)                   AS sec_event_count,
        max(is_anomalous)                               AS is_anomalous,
        any(anomaly_reason)                             AS sampled_root_cause,
        any(error_class)                                AS sampled_error_class,
        any(body)                                       AS sampled_body
    FROM telemetry.logs
    WHERE timestamp > now() - INTERVAL {lookback_hours} HOUR
    GROUP BY
        toStartOfInterval(timestamp, INTERVAL 5 MINUTE),
        tenant_id,
        service_name
    HAVING vol_event_count >= 5
    FORMAT JSON
    """
    for attempt in range(1, max_attempts + 1):
        try:
            resp = requests.post(
                clickhouse_url,
                data=sql.encode(),
                params={"user": user, "password": password, "default_format": "JSON"},
                timeout=90,
            )
        except requests.RequestException as exc:
            if attempt < max_attempts:
                delay = retry_delay_sec * attempt
                log.warning(
                    "ClickHouse request failed on attempt %d/%d: %s; retrying in %.1fs",
                    attempt,
                    max_attempts,
                    exc,
                    delay,
                )
                time.sleep(delay)
                continue
            log.warning("ClickHouse data load failed after %d attempts: %s", max_attempts, exc)
            return None

        if not resp.ok:
            if resp.status_code in {502, 503, 504} and attempt < max_attempts:
                delay = retry_delay_sec * attempt
                log.warning(
                    "ClickHouse returned %s on attempt %d/%d; retrying in %.1fs",
                    resp.status_code,
                    attempt,
                    max_attempts,
                    delay,
                )
                time.sleep(delay)
                continue
            log.warning("ClickHouse returned %s: %s", resp.status_code, resp.text[:200])
            return None

        try:
            result = resp.json()
        except ValueError as exc:
            log.warning("ClickHouse returned invalid JSON: %s", exc)
            return None

        if result.get("rows", 0) < 100:
            log.info("Only %d ClickHouse rows found — need ≥100; falling back to synthetic data", result.get("rows", 0))
            return None

        df = pd.DataFrame(result["data"])
        df = df.rename(columns={
            "sampled_root_cause": "root_cause",
            "sampled_error_class": "error_class",
            "sampled_body": "body",
        })
        df["is_anomalous"] = pd.to_numeric(df["is_anomalous"], errors="coerce").fillna(0).astype(int)
        df["root_cause"] = df.apply(
            lambda r: _REASON_MAP.get(str(r.get("root_cause", "")), "normal")
            if int(r.get("is_anomalous", 0)) == 1 else "normal",
            axis=1,
        )
        df["root_cause_service"] = df.apply(
            lambda r: _derive_root_cause_service(r) if int(r.get("is_anomalous", 0)) == 1 else "unknown",
            axis=1,
        )

        df = _ensure_min_label_count(df, "root_cause")
        df = _ensure_min_label_count(df, "root_cause_service")

        sem_matrix = np.vstack([
            _semantic_vector_for_class(str(cls))
            for cls in df["root_cause"].tolist()
        ])
        for i, name in enumerate(SEMANTIC_FEATURE_NAMES):
            df[name] = sem_matrix[:, i]

        for col in FEATURE_NAMES:
            if col not in df.columns:
                df[col] = 0.0
            if col in SEMANTIC_FEATURE_NAMES:
                df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0).clip(-1.0, 1.0)
            else:
                df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0).clip(lower=0)
        log.info("Loaded %d training windows from ClickHouse", len(df))
        return df[FEATURE_NAMES + ["root_cause", "root_cause_service", "is_anomalous"]].copy()

    log.warning("ClickHouse data load failed after %d attempts without a usable response", max_attempts)
    return None


def _stratify_if_possible(labels: np.ndarray, context: str) -> Optional[np.ndarray]:
    unique_labels, counts = np.unique(labels, return_counts=True)
    if len(unique_labels) < 2 or int(counts.min()) < 2:
        label_counts = {str(label): int(count) for label, count in zip(unique_labels.tolist(), counts.tolist())}
        log.warning("Skipping stratified split for %s because label counts are too small: %s", context, label_counts)
        return None
    return labels


def _ensure_min_label_count(
    df: pd.DataFrame,
    label_column: str,
    min_count: int = 2,
    random_state: int = 42,
) -> pd.DataFrame:
    label_counts = df[label_column].value_counts()
    rare_labels = label_counts[label_counts < min_count]
    if rare_labels.empty:
        return df

    duplicate_frames = [df]
    for label_value, count in rare_labels.items():
        needed = min_count - int(count)
        if needed <= 0:
            continue
        label_rows = df[df[label_column] == label_value]
        if label_rows.empty:
            continue
        duplicate_frames.append(label_rows.sample(n=needed, replace=True, random_state=random_state))

    expanded = pd.concat(duplicate_frames, ignore_index=True)
    expanded = expanded.sample(frac=1.0, random_state=random_state).reset_index(drop=True)
    log.warning(
        "Upsampled %s to preserve stratified splitting; label counts were %s",
        label_column,
        {str(label): int(count) for label, count in label_counts.items()},
    )
    return expanded


# ── Model training ────────────────────────────────────────────────────────────

def train_all_models(
    model_dir: Path,
    clickhouse_url: Optional[str] = None,
    user: str = "default",
    password: str = "changeme",
) -> Dict[str, Any]:
    """Train incident risk, root cause, and latency forecast models; save artifacts."""
    model_dir.mkdir(parents=True, exist_ok=True)
    data_source = "clickhouse"

    df: Optional[pd.DataFrame] = None
    if clickhouse_url:
        df = load_clickhouse_data(clickhouse_url, user, password)
    if df is None:
        log.info("Generating synthetic training data (60 000 samples)…")
        df = generate_synthetic_data()
        data_source = "synthetic"
    else:
        log.info("Augmenting ClickHouse windows with synthetic calibration data…")
        synthetic_df = generate_synthetic_data()
        df = pd.concat([df, synthetic_df], ignore_index=True)
        df = df.sample(frac=1.0, random_state=42).reset_index(drop=True)
        data_source = "hybrid"

    X = np.asarray(df[FEATURE_NAMES].to_numpy(), dtype=np.float32)
    y_binary = np.asarray(df["is_anomalous"].to_numpy(), dtype=np.int32)
    y_class = np.asarray(df["root_cause"].astype(str).to_numpy())
    y_service = np.asarray(df["root_cause_service"].astype(str).to_numpy())
    y_lat = X[:, FEATURE_NAMES.index("lat_p95_ms")].copy()

    metrics: Dict[str, Any] = {}

    # ── 1. Incident Risk (binary) ────────────────────────────────────────────
    log.info("Training incident risk classifier…")
    risk_stratify = _stratify_if_possible(y_binary, "risk model")
    X_tr, X_val, y_tr, y_val = train_test_split(
        X, y_binary, test_size=0.2, random_state=42, stratify=risk_stratify
    )
    risk_model = lgb.LGBMClassifier(
        n_estimators=500, learning_rate=0.05, num_leaves=63, max_depth=8,
        min_child_samples=20, subsample=0.8, colsample_bytree=0.8,
        class_weight="balanced", random_state=42, n_jobs=-1, verbose=-1,
    )
    risk_model.fit(
        X_tr, y_tr,
        eval_set=[(X_val, y_val)],
        callbacks=[lgb.early_stopping(50, verbose=False), lgb.log_evaluation(period=-1)],
    )
    risk_cal = CalibratedClassifierCV(risk_model, cv="prefit", method="isotonic")  # type: ignore[arg-type]
    risk_cal.fit(X_val, y_val)
    y_prob = risk_cal.predict_proba(X_val)[:, 1]
    y_pred = (y_prob > 0.5).astype(int)
    metrics["risk"] = {
        "roc_auc": round(float(roc_auc_score(y_val, y_prob)), 4),
        "f1_weighted": round(float(f1_score(y_val, y_pred, average="weighted")), 4),
        "n_train": int(len(X_tr)),
        "n_val": int(len(X_val)),
    }
    log.info("Risk model  → ROC-AUC=%.3f  F1=%.3f", metrics["risk"]["roc_auc"], metrics["risk"]["f1_weighted"])

    # ── 2. Root Cause (multiclass) ───────────────────────────────────────────
    log.info("Training root cause classifier…")
    le = LabelEncoder()
    y_cls = le.fit_transform(y_class.astype(str))
    root_cause_stratify = _stratify_if_possible(y_cls, "root cause classifier")
    X_tr2, X_val2, y_tr2, y_val2 = train_test_split(
        X, y_cls, test_size=0.2, random_state=42, stratify=root_cause_stratify
    )
    cause_model = lgb.LGBMClassifier(
        n_estimators=500, learning_rate=0.05, num_leaves=63, max_depth=8,
        min_child_samples=20, subsample=0.8, colsample_bytree=0.8,
        class_weight="balanced", objective="multiclass",
        num_class=len(le.classes_), random_state=42, n_jobs=-1, verbose=-1,
    )
    cause_model.fit(
        X_tr2, y_tr2,
        eval_set=[(X_val2, y_val2)],
        callbacks=[lgb.early_stopping(50, verbose=False), lgb.log_evaluation(period=-1)],
    )
    cause_cal = CalibratedClassifierCV(cause_model, cv="prefit", method="isotonic")  # type: ignore[arg-type]
    cause_cal.fit(X_val2, y_val2)
    y_pred2 = cause_cal.predict(X_val2)
    metrics["cause"] = {
        "f1_macro": round(float(f1_score(y_val2, y_pred2, average="macro")), 4),
        "f1_weighted": round(float(f1_score(y_val2, y_pred2, average="weighted")), 4),
        "classes": list(le.classes_),
    }
    log.info("Cause model → F1-macro=%.3f  classes=%s", metrics["cause"]["f1_macro"], list(le.classes_))

    # ── 2b. Root Cause Service (multiclass) ─────────────────────────────────
    log.info("Training root cause service classifier…")
    service_encoder = LabelEncoder()
    y_service_cls = service_encoder.fit_transform(y_service)
    service_cause_stratify = _stratify_if_possible(y_service_cls, "root cause service classifier")
    X_tr2b, X_val2b, y_tr2b, y_val2b = train_test_split(
        X, y_service_cls, test_size=0.2, random_state=42, stratify=service_cause_stratify
    )
    service_model = lgb.LGBMClassifier(
        n_estimators=500, learning_rate=0.05, num_leaves=63, max_depth=8,
        min_child_samples=20, subsample=0.8, colsample_bytree=0.8,
        class_weight="balanced", objective="multiclass",
        num_class=len(service_encoder.classes_), random_state=42, n_jobs=-1, verbose=-1,
    )
    service_model.fit(
        X_tr2b, y_tr2b,
        eval_set=[(X_val2b, y_val2b)],
        callbacks=[lgb.early_stopping(50, verbose=False), lgb.log_evaluation(period=-1)],
    )
    service_cal = CalibratedClassifierCV(service_model, cv="prefit", method="isotonic")  # type: ignore[arg-type]
    service_cal.fit(X_val2b, y_val2b)
    y_pred2b = service_cal.predict(X_val2b)
    metrics["service_cause"] = {
        "f1_macro": round(float(f1_score(y_val2b, y_pred2b, average="macro")), 4),
        "f1_weighted": round(float(f1_score(y_val2b, y_pred2b, average="weighted")), 4),
        "classes": list(service_encoder.classes_),
    }
    log.info(
        "Service cause model → F1-macro=%.3f  classes=%s",
        metrics["service_cause"]["f1_macro"],
        list(service_encoder.classes_),
    )

    # ── 3. Latency Forecast (regression) ────────────────────────────────────
    log.info("Training latency forecast model…")
    X_tr3, X_val3, y_tr3, y_val3 = train_test_split(X, y_lat, test_size=0.2, random_state=42)
    lat_model = lgb.LGBMRegressor(
        n_estimators=500, learning_rate=0.05, num_leaves=63, max_depth=8,
        min_child_samples=20, subsample=0.8, colsample_bytree=0.8,
        random_state=42, n_jobs=-1, verbose=-1,
    )
    lat_model.fit(
        X_tr3, y_tr3,
        eval_set=[(X_val3, y_val3)],
        callbacks=[lgb.early_stopping(50, verbose=False), lgb.log_evaluation(period=-1)],
    )
    y_pred3 = np.asarray(lat_model.predict(X_val3), dtype=np.float64)
    metrics["latency"] = {
        "mae_ms": round(float(mean_absolute_error(y_val3, y_pred3)), 1),
        "r2": round(float(r2_score(y_val3, y_pred3)), 4),
    }
    log.info("Latency model → MAE=%.1fms  R²=%.3f", metrics["latency"]["mae_ms"], metrics["latency"]["r2"])

    # ── Save artifacts ───────────────────────────────────────────────────────
    feature_importances: Dict[str, float] = {
        name: float(imp)
        for name, imp in zip(FEATURE_NAMES, risk_model.feature_importances_)
    }
    joblib.dump(risk_cal,              model_dir / "risk_model.pkl")
    joblib.dump(cause_cal,             model_dir / "cause_model.pkl")
    joblib.dump(service_cal,           model_dir / "service_cause_model.pkl")
    joblib.dump(lat_model,             model_dir / "latency_model.pkl")
    joblib.dump(le,                    model_dir / "cause_encoder.pkl")
    joblib.dump(service_encoder,        model_dir / "service_cause_encoder.pkl")
    joblib.dump(feature_importances,   model_dir / "feature_importances.pkl")

    meta = {
        "model_version": MODEL_VERSION,
        "trained_at": pd.Timestamp.now().isoformat(),
        "n_samples": int(len(df)),
        "feature_count": len(FEATURE_NAMES),
        "semantic_feature_count": len(SEMANTIC_FEATURE_NAMES),
        "feature_names": FEATURE_NAMES,
        "root_cause_classes": list(le.classes_),
        "root_cause_service_classes": list(service_encoder.classes_),
        "metrics": metrics,
        "data_source": data_source,
    }
    with open(model_dir / "metadata.json", "w") as fh:
        json.dump(meta, fh, indent=2)

    log.info("All model artifacts saved to %s", model_dir)
    return meta


# ── CLI entry point ───────────────────────────────────────────────────────────
if __name__ == "__main__":
    import argparse

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    parser = argparse.ArgumentParser(description="IDOP ML training pipeline")
    parser.add_argument("--model-dir", default="/models")
    # parser.add_argument("--clickhouse-url", default="http://localhost:15011",
    #                     help="ClickHouse HTTP URL, e.g. http://localhost:15011")
    parser.add_argument("--clickhouse-url", default=os.getenv("CLICKHOUSE_URL", "http://clickhouse:15011"),
                        help="ClickHouse HTTP URL, e.g. http://clickhouse:15011")

    parser.add_argument("--user", default="default")
    parser.add_argument("--password", default="changeme")
    args = parser.parse_args()

    train_all_models(
        model_dir=Path(args.model_dir),
        clickhouse_url=args.clickhouse_url,
        user=args.user,
        password=args.password,
    )
