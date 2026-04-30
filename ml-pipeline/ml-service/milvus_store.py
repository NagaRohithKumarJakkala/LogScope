import logging
import threading
import time
from typing import Any, Dict, Optional, Sequence

try:
    from pymilvus import Collection, CollectionSchema, DataType, FieldSchema, connections, utility  # type: ignore

    _PYMILVUS_AVAILABLE = True
except Exception:  # pragma: no cover
    Collection = None  # type: ignore
    CollectionSchema = None  # type: ignore
    DataType = None  # type: ignore
    FieldSchema = None  # type: ignore
    connections = None  # type: ignore
    utility = None  # type: ignore
    _PYMILVUS_AVAILABLE = False


log = logging.getLogger("idop.milvus-store")


class MilvusVectorStore:
    """Best-effort Milvus vector sink for processed telemetry vectors."""

    def __init__(
        self,
        enabled: bool,
        host: str,
        port: int,
        collection_name: str,
        vector_dim: int,
    ) -> None:
        self.enabled = bool(enabled)
        self.host = host
        self.port = int(port)
        self.collection_name = collection_name
        self.vector_dim = max(1, int(vector_dim))
        self.alias = "idop_milvus"

        self._lock = threading.Lock()
        self._collection: Optional[Any] = None
        self._last_error = ""
        self._connected = False
        self._retry_interval_sec = 10.0
        self._next_retry_ts = 0.0

        if not self.enabled:
            log.info("Milvus vector sink disabled via config.")
            return
        if not _PYMILVUS_AVAILABLE:
            self.enabled = False
            self._last_error = "pymilvus_not_installed"
            log.warning("pymilvus is unavailable; Milvus vector sink disabled.")
            return

        # Best effort connect at startup; on failures we retry during writes.
        try:
            self._connect_and_prepare()
        except Exception as exc:
            self._last_error = str(exc)
            self._next_retry_ts = time.time() + self._retry_interval_sec
            log.warning("Milvus startup connection failed (will retry lazily): %s", exc)

    def _connect_and_prepare(self) -> None:
        with self._lock:
            if self._collection is not None:
                return
            self._connect_locked()
            self._ensure_collection_locked()

    def _connect_locked(self) -> None:
        assert connections is not None
        connections.connect(
            alias=self.alias,
            host=self.host,
            port=str(self.port),
            timeout=1.0,
        )
        self._connected = True

    def _ensure_collection_locked(self) -> None:
        assert FieldSchema is not None
        assert CollectionSchema is not None
        assert Collection is not None
        assert utility is not None
        assert DataType is not None

        if not utility.has_collection(self.collection_name, using=self.alias):
            fields = [
                FieldSchema(name="id", dtype=DataType.INT64, is_primary=True, auto_id=True),
                FieldSchema(name="tenant_id", dtype=DataType.VARCHAR, max_length=128),
                FieldSchema(name="service_name", dtype=DataType.VARCHAR, max_length=256),
                FieldSchema(name="trace_id", dtype=DataType.VARCHAR, max_length=128),
                FieldSchema(name="template_id", dtype=DataType.VARCHAR, max_length=64),
                FieldSchema(name="event_ts_ms", dtype=DataType.INT64),
                FieldSchema(name="vector", dtype=DataType.FLOAT_VECTOR, dim=self.vector_dim),
                FieldSchema(name="inserted_at_ms", dtype=DataType.INT64),
            ]
            schema = CollectionSchema(
                fields=fields,
                description="Processed vectorized telemetry logs for ANN retrieval",
                enable_dynamic_field=False,
            )
            collection = Collection(
                name=self.collection_name,
                schema=schema,
                using=self.alias,
                shards_num=2,
            )
            collection.create_index(
                field_name="vector",
                index_params={"index_type": "AUTOINDEX", "metric_type": "COSINE", "params": {}},
            )
        else:
            collection = Collection(name=self.collection_name, using=self.alias)

        collection.load()
        self._collection = collection
        self._last_error = ""

    def store_vector(
        self,
        tenant_id: str,
        service_name: str,
        trace_id: str,
        template_id: str,
        event_ts_ms: int,
        vector: Sequence[float],
    ) -> bool:
        if not self.enabled:
            return False

        vec = [float(v) for v in vector]
        if len(vec) != self.vector_dim:
            self._last_error = f"dimension_mismatch:{len(vec)}!={self.vector_dim}"
            log.warning("Skipping Milvus insert due to vector dimension mismatch: %s", self._last_error)
            return False

        try:
            if self._collection is None:
                now_ts = time.time()
                if now_ts < self._next_retry_ts:
                    return False
                self._connect_and_prepare()

            assert self._collection is not None
            rows = [
                [str(tenant_id or "default")[:128]],
                [str(service_name or "unknown")[:256]],
                [str(trace_id or "none")[:128]],
                [str(template_id or "")[:64]],
                [int(event_ts_ms)],
                [vec],
                [int(time.time() * 1000)],
            ]
            self._collection.insert(rows)
            self._last_error = ""
            self._next_retry_ts = 0.0
            return True
        except Exception as exc:
            self._last_error = str(exc)
            self._collection = None
            self._connected = False
            self._next_retry_ts = time.time() + self._retry_interval_sec
            log.warning("Milvus insert failed (fail-open): %s", exc)
            return False

    def health(self) -> Dict[str, Any]:
        return {
            "enabled": self.enabled,
            "connected": self._connected and self._collection is not None,
            "collection": self.collection_name,
            "vector_dim": self.vector_dim,
            "last_error": self._last_error,
        }
