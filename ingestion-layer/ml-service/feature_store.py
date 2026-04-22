import json
import logging
import time
from collections import deque
from typing import Any, Dict, List, Optional, Tuple

try:
    import redis  # type: ignore
except Exception:  # pragma: no cover
    redis = None

log = logging.getLogger("idop.feature-store")


def _safe_key(value: str) -> str:
    return (value or "unknown").replace(":", "_")


class FeatureStore:
    """
    Lightweight online feature store for short-horizon (1-2h) rolling context.

    Backend priority:
      1. Redis (shared, multi-replica safe)
      2. In-process memory fallback (dev mode / degraded mode)
    """

    def __init__(
        self,
        redis_url: str,
        ttl_seconds: int = 7200,
        history_size: int = 48,
    ) -> None:
        self.redis_url = redis_url
        self.ttl_seconds = max(300, int(ttl_seconds))
        self.history_size = max(8, int(history_size))

        self._client = None
        self._fallback: Dict[str, deque] = {}

        self._connect()

    def _connect(self) -> None:
        if redis is None:
            log.warning("redis package unavailable; using in-memory feature store fallback")
            return
        try:
            client = redis.Redis.from_url(self.redis_url, decode_responses=True)
            client.ping()
            self._client = client
            log.info("Feature store connected to Redis: %s", self.redis_url)
        except Exception as exc:
            self._client = None
            log.warning("Redis unavailable (%s). Falling back to in-memory feature store", exc)

    def _history_key(self, tenant_id: str, service_name: str) -> str:
        return f"idop:fs:{_safe_key(tenant_id)}:{_safe_key(service_name)}"

    def _upsert_event(self, key: str, event: Dict[str, Any]) -> None:
        if self._client is not None:
            encoded = json.dumps(event)
            pipe = self._client.pipeline()
            pipe.rpush(key, encoded)
            pipe.ltrim(key, -self.history_size, -1)
            pipe.expire(key, self.ttl_seconds)
            pipe.execute()
            return

        q = self._fallback.get(key)
        if q is None:
            q = deque(maxlen=self.history_size)
            self._fallback[key] = q
        q.append(event)

    def _read_events(self, key: str) -> List[Dict[str, Any]]:
        if self._client is not None:
            raw = self._client.lrange(key, 0, -1)
            out: List[Dict[str, Any]] = []
            for item in raw:
                try:
                    out.append(json.loads(item))
                except Exception:
                    continue
            return out

        q = self._fallback.get(key)
        if q is None:
            return []
        return list(q)

    def _summarize(self, events: List[Dict[str, Any]]) -> Dict[str, float]:
        if not events:
            return {
                "rolling_error_rate_avg": 0.0,
                "rolling_error_rate_max": 0.0,
                "rolling_latency_p95_avg": 0.0,
                "rolling_anomaly_rate": 0.0,
                "rolling_risk_avg": 0.0,
                "windows_seen": 0.0,
            }

        now_ms = int(time.time() * 1000)
        cutoff_ms = now_ms - (self.ttl_seconds * 1000)
        recent = [e for e in events if int(e.get("window_end_ms", 0)) >= cutoff_ms]
        if not recent:
            recent = events

        error_rates = [float(e.get("error_rate", 0.0)) for e in recent]
        lat_p95 = [float(e.get("latency_p95_ms", 0.0)) for e in recent]
        anomaly_rates = [float(e.get("anomaly_ratio", 0.0)) for e in recent]
        risks = [float(e.get("risk_score", 0.0)) for e in recent]

        def _avg(vals: List[float]) -> float:
            return float(sum(vals) / len(vals)) if vals else 0.0

        return {
            "rolling_error_rate_avg": _avg(error_rates),
            "rolling_error_rate_max": float(max(error_rates)) if error_rates else 0.0,
            "rolling_latency_p95_avg": _avg(lat_p95),
            "rolling_anomaly_rate": _avg(anomaly_rates),
            "rolling_risk_avg": _avg(risks),
            "windows_seen": float(len(recent)),
        }

    def update_window(
        self,
        tenant_id: str,
        service_name: str,
        window_end_ms: int,
        error_rate: float,
        latency_p95_ms: float,
        anomaly_count: float,
        event_count: float,
        risk_score: float,
    ) -> None:
        event_count = max(float(event_count), 1.0)
        anomaly_ratio = max(0.0, float(anomaly_count)) / event_count
        event = {
            "window_end_ms": int(window_end_ms),
            "error_rate": float(error_rate),
            "latency_p95_ms": float(latency_p95_ms),
            "anomaly_ratio": float(anomaly_ratio),
            "risk_score": float(risk_score),
        }

        service_key = self._history_key(tenant_id, service_name)
        tenant_key = self._history_key(tenant_id, "__tenant__")

        self._upsert_event(service_key, event)
        self._upsert_event(tenant_key, event)

    def get_context(self, tenant_id: str, service_name: str) -> Dict[str, float]:
        service_events = self._read_events(self._history_key(tenant_id, service_name))
        tenant_events = self._read_events(self._history_key(tenant_id, "__tenant__"))

        service_ctx = self._summarize(service_events)
        tenant_ctx = self._summarize(tenant_events)

        # Prefer service-level context; backfill from tenant-level if sparse.
        windows_seen = service_ctx["windows_seen"]
        if windows_seen >= 4:
            out = service_ctx
            out["context_scope"] = 1.0  # service-level
            return out

        out = {
            "rolling_error_rate_avg": service_ctx["rolling_error_rate_avg"] or tenant_ctx["rolling_error_rate_avg"],
            "rolling_error_rate_max": service_ctx["rolling_error_rate_max"] or tenant_ctx["rolling_error_rate_max"],
            "rolling_latency_p95_avg": service_ctx["rolling_latency_p95_avg"] or tenant_ctx["rolling_latency_p95_avg"],
            "rolling_anomaly_rate": service_ctx["rolling_anomaly_rate"] or tenant_ctx["rolling_anomaly_rate"],
            "rolling_risk_avg": service_ctx["rolling_risk_avg"] or tenant_ctx["rolling_risk_avg"],
            "windows_seen": service_ctx["windows_seen"] + tenant_ctx["windows_seen"],
            "context_scope": 0.0,  # tenant-level fallback
        }
        return out

    def health(self) -> Dict[str, Any]:
        connected = False
        backend = "memory"
        if self._client is not None:
            backend = "redis"
            try:
                connected = bool(self._client.ping())
            except Exception:
                connected = False
        else:
            connected = True

        return {
            "backend": backend,
            "connected": connected,
            "ttl_seconds": self.ttl_seconds,
            "history_size": self.history_size,
        }
