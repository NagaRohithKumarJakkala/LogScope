"""
IDOP ML Prediction Service
==========================
FastAPI microservice exposing real-time ML inference for the IDOP pipeline.

Architectural upgrades in this version:
  - Externalized model serving (already decoupled from Flink JVM)
  - Redis-backed online feature store for 1-2h rolling context
  - Semantic embedding projection from contextual log text (MiniLM with fallback)
  - Runtime risk adjustment using online context (no heavy SQL on hot path)
"""

import hashlib
import json
import logging
import os
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from feature_store import FeatureStore
from train import (
    CATEGORY_NAMES,
    FEATURE_NAMES,
    MODEL_VERSION,
    SEMANTIC_FEATURE_NAMES,
    train_all_models,
)

log = logging.getLogger("idop.ml-service")
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

# ── Configuration ─────────────────────────────────────────────────────────────
MODEL_DIR = Path(os.getenv("MODEL_DIR", "/models"))
CLICKHOUSE_URL = os.getenv("CLICKHOUSE_URL", "http://clickhouse:8123")
CLICKHOUSE_USER = os.getenv("CLICKHOUSE_USER", "default")
CLICKHOUSE_PASSWORD = os.getenv("CLICKHOUSE_PASSWORD", "changeme")
SLO_LATENCY_MS = float(os.getenv("SLO_LATENCY_MS", "1000"))

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")
FEATURE_STORE_TTL_SEC = int(os.getenv("FEATURE_STORE_TTL_SEC", "7200"))
FEATURE_STORE_HISTORY_SIZE = int(os.getenv("FEATURE_STORE_HISTORY_SIZE", "48"))

ENABLE_SEMANTIC_EMBEDDINGS = os.getenv("ENABLE_SEMANTIC_EMBEDDINGS", "true").lower() == "true"
EMBEDDING_MODEL_NAME = os.getenv("EMBEDDING_MODEL_NAME", "sentence-transformers/all-MiniLM-L6-v2")

# ── In-memory model/service state ─────────────────────────────────────────────
_models: Dict[str, Any] = {}
_metadata: Dict[str, Any] = {}
_feature_store = FeatureStore(
    redis_url=REDIS_URL,
    ttl_seconds=FEATURE_STORE_TTL_SEC,
    history_size=FEATURE_STORE_HISTORY_SIZE,
)

_embedding_model: Optional[Any] = None
_embedding_backend = "disabled"


def _load_models() -> bool:
    """Load all artifacts from MODEL_DIR. Returns True on success."""
    global _models, _metadata
    required = ["risk_model.pkl", "cause_model.pkl", "latency_model.pkl", "cause_encoder.pkl"]
    if not all((MODEL_DIR / f).exists() for f in required):
        return False

    try:
        _models["risk"] = joblib.load(MODEL_DIR / "risk_model.pkl")
        _models["cause"] = joblib.load(MODEL_DIR / "cause_model.pkl")
        _models["latency"] = joblib.load(MODEL_DIR / "latency_model.pkl")
        _models["cause_encoder"] = joblib.load(MODEL_DIR / "cause_encoder.pkl")

        imp_path = MODEL_DIR / "feature_importances.pkl"
        _models["feature_importances"] = joblib.load(imp_path) if imp_path.exists() else {}

        meta_path = MODEL_DIR / "metadata.json"
        if meta_path.exists():
            with open(meta_path) as fh:
                _metadata.update(json.load(fh))

        if "feature_count" not in _metadata:
            n_features = getattr(_models["risk"], "n_features_in_", len(FEATURE_NAMES))
            _metadata["feature_count"] = int(n_features)

        log.info(
            "Models loaded (version=%s, feature_count=%s)",
            _metadata.get("model_version", "?"),
            _metadata.get("feature_count"),
        )
        return True
    except Exception as exc:
        log.error("Failed to load models: %s", exc)
        return False


def _init_embedding_model() -> None:
    global _embedding_model, _embedding_backend

    if not ENABLE_SEMANTIC_EMBEDDINGS or len(SEMANTIC_FEATURE_NAMES) == 0:
        _embedding_backend = "disabled"
        _embedding_model = None
        return

    try:
        from sentence_transformers import SentenceTransformer  # type: ignore

        _embedding_model = SentenceTransformer(EMBEDDING_MODEL_NAME)
        _embedding_backend = "sentence-transformers"
        log.info("Semantic embedder initialized: %s", EMBEDDING_MODEL_NAME)
    except Exception as exc:
        _embedding_model = None
        _embedding_backend = "hash-fallback"
        log.warning(
            "Could not initialize semantic embedder (%s). Falling back to deterministic hash embedding.",
            exc,
        )


def _align_vector_for_model(fvec: np.ndarray) -> np.ndarray:
    """Align inference vector width to loaded model feature-count for compatibility."""
    expected = int(_metadata.get("feature_count", len(FEATURE_NAMES)))
    current = int(fvec.shape[1])

    if current == expected:
        return fvec
    if current > expected:
        return fvec[:, :expected]

    pad = np.zeros((1, expected - current), dtype=np.float32)
    return np.concatenate([fvec, pad], axis=1)


def _project_dense_vector(vec: np.ndarray, target_dim: int) -> np.ndarray:
    if target_dim <= 0:
        return np.array([], dtype=np.float32)
    if vec.size == target_dim:
        return vec.astype(np.float32)

    buckets = np.array_split(vec.astype(np.float32), target_dim)
    reduced = np.array([float(np.mean(b)) if b.size > 0 else 0.0 for b in buckets], dtype=np.float32)
    return reduced


def _hash_embedding(texts: List[str], target_dim: int) -> np.ndarray:
    if target_dim <= 0:
        return np.array([], dtype=np.float32)
    out = np.zeros(target_dim, dtype=np.float32)
    for text in texts:
        for token in text.split():
            digest = hashlib.sha256(token.encode("utf-8", errors="ignore")).digest()
            idx = digest[0] % target_dim
            sign = 1.0 if (digest[1] % 2 == 0) else -1.0
            out[idx] += sign * (0.5 + (digest[2] / 255.0))

    norm = float(np.linalg.norm(out))
    if norm > 0:
        out = out / norm
    return out


@asynccontextmanager
async def lifespan(app: FastAPI):
    _init_embedding_model()

    if not _load_models():
        log.info("No pre-trained models found; training from scratch on startup")
        try:
            meta = train_all_models(
                model_dir=MODEL_DIR,
                clickhouse_url=CLICKHOUSE_URL,
                user=CLICKHOUSE_USER,
                password=CLICKHOUSE_PASSWORD,
            )
            _metadata.update(meta)
            _load_models()
        except Exception as exc:
            log.error("Startup training failed: %s — service will return 503 until /train is called", exc)

    yield
    log.info("IDOP ML service shutting down")


app = FastAPI(
    title="IDOP ML Prediction Service",
    description="Real-time error prediction for the IDOP observability platform",
    version="2.0.0",
    lifespan=lifespan,
)


# ── Request / Response models ─────────────────────────────────────────────────

class VolumeFeatures(BaseModel):
    event_count: int = 0
    error_count: int = 0
    warn_count: int = 0
    trace_count_distinct: int = 0


class RateFeatures(BaseModel):
    error_rate: float = 0.0
    error_velocity: float = 0.0
    stack_trace_ratio: float = 0.0
    server_error_rate: float = 0.0


class LatencyFeatures(BaseModel):
    latency_avg_ms: float = 0.0
    latency_p50_ms: float = 0.0
    latency_p95_ms: float = 0.0
    latency_p99_ms: float = 0.0
    latency_p99_p50_ratio: float = 1.0


class GcFeatures(BaseModel):
    gc_event_count: int = 0
    gc_pause_max_ms: float = 0.0
    gc_pause_avg_ms: float = 0.0


class DependencyFeatures(BaseModel):
    connection_failure_count: int = 0
    connection_wait_avg_ms: float = 0.0
    retry_total: int = 0


class DistributionFeatures(BaseModel):
    severity_entropy: float = 0.0
    exception_type_cardinality: int = 0
    log_body_size_avg_bytes: float = 0.0
    log_body_size_p95_bytes: float = 0.0


class SecurityFeatures(BaseModel):
    security_event_count: int = 0


class FeatureMetadata(BaseModel):
    anomaly_count: int = 0
    representative_trace_ids: List[str] = Field(default_factory=list)
    created_at_epoch_ms: int = 0


class MLFeaturePayloadRequest(BaseModel):
    """Mirrors the Flink MLFeaturePayload JSON schema."""

    service_name: str = Field(default="unknown", alias="service_name")
    tenant_id: str = Field(default="default", alias="tenant_id")
    window_start_epoch_ms: int = Field(default=0, alias="window_start_epoch_ms")
    window_end_epoch_ms: int = Field(default=0, alias="window_end_epoch_ms")
    volume_features: VolumeFeatures = Field(default_factory=VolumeFeatures, alias="volume_features")
    rate_features: RateFeatures = Field(default_factory=RateFeatures, alias="rate_features")
    latency_features: LatencyFeatures = Field(default_factory=LatencyFeatures, alias="latency_features")
    gc_features: GcFeatures = Field(default_factory=GcFeatures, alias="gc_features")
    dependency_features: DependencyFeatures = Field(default_factory=DependencyFeatures, alias="dependency_features")
    distribution_features: DistributionFeatures = Field(
        default_factory=DistributionFeatures,
        alias="distribution_features",
    )
    category_distribution: Dict[str, float] = Field(default_factory=dict, alias="category_distribution")
    security_features: SecurityFeatures = Field(default_factory=SecurityFeatures, alias="security_features")
    metadata: FeatureMetadata = Field(default_factory=FeatureMetadata, alias="metadata")
    historical_context: List[Dict[str, Any]] = Field(default_factory=list, alias="historical_context")

    model_config = {"populate_by_name": True, "extra": "ignore"}


class PredictionResponse(BaseModel):
    prediction_id: str
    tenant_id: str
    service_name: str
    window_start_epoch_ms: int
    window_end_epoch_ms: int
    predicted_at_epoch_ms: int
    # Incident risk
    risk_score: float = Field(ge=0.0, le=1.0)
    risk_level: str
    # Root cause
    predicted_class: str
    class_confidence: float = Field(ge=0.0, le=1.0)
    # Latency
    latency_forecast_ms: float
    slo_breach: bool
    slo_breach_risk: float = Field(ge=0.0, le=1.0)
    # Explainability
    top_features: Dict[str, float]
    # Metadata
    model_version: str
    inference_succeeded: bool
    error_message: Optional[str] = None


# ── Feature extraction ────────────────────────────────────────────────────────

def _extract_semantic_texts(p: MLFeaturePayloadRequest) -> List[str]:
    texts: List[str] = []

    for row in p.historical_context[:20]:
        body = row.get("body")
        if isinstance(body, str) and body.strip():
            texts.append(body[:512])

    top_categories = sorted(
        p.category_distribution.items(),
        key=lambda item: item[1],
        reverse=True,
    )[:3]
    if top_categories:
        texts.append(" ".join([f"{name}:{value:.4f}" for name, value in top_categories]))

    if p.metadata.anomaly_count > 0:
        texts.append(f"anomaly_count:{p.metadata.anomaly_count}")

    return texts[:24]


def _semantic_embedding_features(p: MLFeaturePayloadRequest) -> List[float]:
    target_dim = len(SEMANTIC_FEATURE_NAMES)
    if target_dim == 0:
        return []

    texts = _extract_semantic_texts(p)
    if not texts:
        return [0.0] * target_dim

    try:
        if _embedding_model is not None:
            dense = _embedding_model.encode(
                texts,
                convert_to_numpy=True,
                normalize_embeddings=True,
            )
            pooled = np.mean(np.asarray(dense, dtype=np.float32), axis=0)
            projected = _project_dense_vector(pooled, target_dim)
            return projected.astype(np.float32).tolist()
    except Exception as exc:
        log.warning("Semantic embedding inference failed; using hash fallback: %s", exc)

    return _hash_embedding(texts, target_dim).astype(np.float32).tolist()


def _extract_feature_vector(p: MLFeaturePayloadRequest) -> np.ndarray:
    """Flatten MLFeaturePayload into numeric+semantic feature vector."""
    vol = p.volume_features
    rate = p.rate_features
    lat = p.latency_features
    gc = p.gc_features
    dep = p.dependency_features
    dist = p.distribution_features
    cat = p.category_distribution
    sec = p.security_features

    base_vec: List[float] = [
        # Volume (4)
        float(vol.event_count),
        float(vol.error_count),
        float(vol.warn_count),
        float(vol.trace_count_distinct),
        # Rate (4)
        float(rate.error_rate),
        float(rate.error_velocity),
        float(rate.stack_trace_ratio),
        float(rate.server_error_rate),
        # Latency (5)
        float(lat.latency_avg_ms),
        float(lat.latency_p50_ms),
        float(lat.latency_p95_ms),
        float(lat.latency_p99_ms),
        float(lat.latency_p99_p50_ratio),
        # GC (3)
        float(gc.gc_event_count),
        float(gc.gc_pause_max_ms),
        float(gc.gc_pause_avg_ms),
        # Dependency (3)
        float(dep.connection_failure_count),
        float(dep.connection_wait_avg_ms),
        float(dep.retry_total),
        # Distribution (4)
        float(dist.severity_entropy),
        float(dist.exception_type_cardinality),
        float(dist.log_body_size_avg_bytes),
        float(dist.log_body_size_p95_bytes),
        # Category distribution (17)
        *[float(cat.get(c, 0.0)) for c in CATEGORY_NAMES],
        # Security (1)
        float(sec.security_event_count),
    ]

    sem_vec = _semantic_embedding_features(p)
    vec = np.array(base_vec + sem_vec, dtype=np.float32).reshape(1, -1)
    return _align_vector_for_model(vec)


def _risk_level(score: float) -> str:
    if score < 0.25:
        return "low"
    if score < 0.55:
        return "medium"
    if score < 0.80:
        return "high"
    return "critical"


def _context_risk_adjustment(ctx: Dict[str, float]) -> float:
    """Small risk adjustment from 1-2h online context (feature store)."""
    err_avg = float(ctx.get("rolling_error_rate_avg", 0.0))
    err_max = float(ctx.get("rolling_error_rate_max", 0.0))
    anom_rate = float(ctx.get("rolling_anomaly_rate", 0.0))
    lat_avg = float(ctx.get("rolling_latency_p95_avg", 0.0))
    prior_risk = float(ctx.get("rolling_risk_avg", 0.0))

    latency_component = 0.0
    if SLO_LATENCY_MS > 0:
        latency_component = max(0.0, (lat_avg - SLO_LATENCY_MS) / SLO_LATENCY_MS)

    boost = (
        (err_avg * 0.22)
        + (err_max * 0.10)
        + (anom_rate * 0.24)
        + (latency_component * 0.18)
        + (prior_risk * 0.08)
    )
    return float(min(0.20, max(0.0, boost)))


def _top_features(fvec: np.ndarray, importances: Dict[str, float], n: int = 5) -> Dict[str, float]:
    """Return top-N features by (global importance × |feature value|)."""
    limit = min(fvec.shape[1], len(FEATURE_NAMES))
    weighted = {
        FEATURE_NAMES[i]: abs(float(fvec[0, i])) * float(importances.get(FEATURE_NAMES[i], 0.0))
        for i in range(limit)
    }
    top = sorted(weighted.items(), key=lambda x: x[1], reverse=True)[:n]
    total = sum(v for _, v in top) or 1.0
    return {k: round(v / total, 4) for k, v in top}


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.post("/predict", response_model=PredictionResponse)
async def predict(payload: MLFeaturePayloadRequest):
    if not _models:
        raise HTTPException(status_code=503, detail="Models not loaded; call POST /train first")

    try:
        fvec = _extract_feature_vector(payload)
        ctx = _feature_store.get_context(payload.tenant_id, payload.service_name)

        # 1. Incident risk
        risk_proba = _models["risk"].predict_proba(fvec)[0]
        risk_raw = float(risk_proba[1]) if len(risk_proba) > 1 else float(risk_proba[0])
        risk_boost = _context_risk_adjustment(ctx)
        risk_score = float(np.clip(risk_raw + risk_boost, 0.0, 1.0))

        # 2. Root cause
        cause_proba = _models["cause"].predict_proba(fvec)[0]
        cause_idx = int(np.argmax(cause_proba))
        predicted_class = str(_models["cause_encoder"].inverse_transform([cause_idx])[0])
        class_confidence = float(cause_proba[cause_idx])

        # 3. Latency forecast + SLO breach
        latency_forecast = float(_models["latency"].predict(fvec)[0])
        slo_breach = latency_forecast > SLO_LATENCY_MS
        slo_breach_risk = min(1.0, latency_forecast / SLO_LATENCY_MS) if SLO_LATENCY_MS > 0 else 0.0

        # 4. Top contributing features
        top = _top_features(fvec, _models.get("feature_importances", {}))

        # Update online feature store for subsequent windows.
        _feature_store.update_window(
            tenant_id=payload.tenant_id,
            service_name=payload.service_name,
            window_end_ms=payload.window_end_epoch_ms,
            error_rate=float(payload.rate_features.error_rate),
            latency_p95_ms=float(payload.latency_features.latency_p95_ms),
            anomaly_count=float(payload.metadata.anomaly_count),
            event_count=float(max(payload.volume_features.event_count, 1)),
            risk_score=risk_score,
        )

        return PredictionResponse(
            prediction_id=str(uuid.uuid4()),
            tenant_id=payload.tenant_id,
            service_name=payload.service_name,
            window_start_epoch_ms=payload.window_start_epoch_ms,
            window_end_epoch_ms=payload.window_end_epoch_ms,
            predicted_at_epoch_ms=int(time.time() * 1000),
            risk_score=round(risk_score, 4),
            risk_level=_risk_level(risk_score),
            predicted_class=predicted_class,
            class_confidence=round(class_confidence, 4),
            latency_forecast_ms=round(max(latency_forecast, 0.0), 1),
            slo_breach=slo_breach,
            slo_breach_risk=round(slo_breach_risk, 4),
            top_features=top,
            model_version=_metadata.get("model_version", MODEL_VERSION),
            inference_succeeded=True,
        )
    except Exception as exc:
        log.error("Inference error for service=%s: %s", payload.service_name, exc)
        raise HTTPException(status_code=500, detail=f"Inference failed: {exc}")


@app.post("/train")
async def trigger_training():
    try:
        meta = train_all_models(
            model_dir=MODEL_DIR,
            clickhouse_url=CLICKHOUSE_URL,
            user=CLICKHOUSE_USER,
            password=CLICKHOUSE_PASSWORD,
        )
        _metadata.update(meta)
        _load_models()
        return {"status": "ok", "metadata": meta}
    except Exception as exc:
        log.error("Retraining failed: %s", exc)
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/health")
async def health():
    return {
        "status": "healthy",
        "models_loaded": bool(_models),
        "model_version": _metadata.get("model_version", "none"),
        "feature_count": _metadata.get("feature_count", len(FEATURE_NAMES)),
        "semantic_embedding_backend": _embedding_backend,
        "feature_store": _feature_store.health(),
        "slo_latency_ms": SLO_LATENCY_MS,
    }


@app.get("/model-info")
async def model_info():
    return {
        "metadata": _metadata,
        "feature_count": len(FEATURE_NAMES),
        "semantic_features": SEMANTIC_FEATURE_NAMES,
        "category_count": len(CATEGORY_NAMES),
        "embedding_backend": _embedding_backend,
        "feature_store": _feature_store.health(),
        "slo_latency_ms": SLO_LATENCY_MS,
    }
