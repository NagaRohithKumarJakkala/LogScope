-- ═══════════════════════════════════════════════════════════
-- 006: ML Predictions Storage
-- Consumes ml-predictions topic produced by Flink MLInferenceFunction.
-- Three-object Kafka Engine → MV → MergeTree pattern, matching the
-- pattern established in 002/003/004 for main telemetry data.
-- ═══════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────────────
-- Step 1: Kafka Engine consumer (raw JSON from ml-predictions topic)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS telemetry.ml_predictions_kafka
(
    prediction_id           String,
    tenant_id               String,
    service_name            String,
    window_start_epoch_ms   Int64,
    window_end_epoch_ms     Int64,
    predicted_at_epoch_ms   Int64,
    risk_score              Float64,
    risk_level              String,
    predicted_class         String,
    class_confidence        Float64,
    root_cause_service      String,
    root_cause_service_confidence Float64,
    latency_forecast_ms     Float64,
    slo_breach              UInt8,
    slo_breach_risk         Float64,
    top_features            String,   -- JSON object: {"feature_name": weight, ...}
    model_version           String,
    inference_succeeded     UInt8,
    error_message           String
)
ENGINE = Kafka
SETTINGS
    kafka_broker_list      = 'redpanda:15006',
    kafka_topic_list       = 'ml-predictions',
    kafka_group_name       = 'clickhouse-ml-predictions-consumer',
    kafka_format           = 'JSONEachRow',
    kafka_skip_broken_messages = 10,
    kafka_num_consumers    = 2;

-- ─────────────────────────────────────────────────────────────────────────────
-- Step 2: MergeTree storage table
-- Partitioned by (date, tenant_id) for efficient time-range + tenant queries.
-- Ordered by (tenant_id, service_name, predicted_at) to support:
--   - per-service history queries with WHERE tenant_id = ? AND service_name = ?
--   - argMax(field, predicted_at) aggregations in the frontend API route
-- 30-day TTL keeps the predictions table small — historical ML trends are
-- derived from the main telemetry.logs table.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS telemetry.ml_predictions
(
    prediction_id           String,
    tenant_id               LowCardinality(String),
    service_name            LowCardinality(String),
    window_start            DateTime64(3),
    window_end              DateTime64(3),
    predicted_at            DateTime64(3),
    risk_score              Float64,
    risk_level              LowCardinality(String),
    predicted_class         LowCardinality(String),
    class_confidence        Float64,
    root_cause_service      LowCardinality(String),
    root_cause_service_confidence Float64,
    latency_forecast_ms     Float64,
    slo_breach              UInt8,
    slo_breach_risk         Float64,
    top_features            String,   -- JSON kept as-is for frontend parsing
    model_version           LowCardinality(String),
    inference_succeeded     UInt8,
    error_message           String
)
ENGINE = MergeTree
PARTITION BY (toYYYYMMDD(predicted_at), tenant_id)
ORDER BY (tenant_id, service_name, predicted_at)
TTL toDateTime(predicted_at) + INTERVAL 30 DAY
SETTINGS index_granularity = 8192;

-- ─────────────────────────────────────────────────────────────────────────────
-- Step 3: Materialized View — route Kafka → MergeTree
-- Filters inference_succeeded = 1 to keep failed/fallback records out of
-- the storage table (they are surfaced as "service_unavailable" in the
-- alerts API instead).
-- fromUnixTimestamp64Milli converts Int64 epoch-ms → DateTime64(3).
-- ─────────────────────────────────────────────────────────────────────────────
CREATE MATERIALIZED VIEW IF NOT EXISTS telemetry.ml_predictions_mv
TO telemetry.ml_predictions
AS
SELECT
    prediction_id,
    tenant_id,
    service_name,
    fromUnixTimestamp64Milli(window_start_epoch_ms)   AS window_start,
    fromUnixTimestamp64Milli(window_end_epoch_ms)     AS window_end,
    fromUnixTimestamp64Milli(predicted_at_epoch_ms)   AS predicted_at,
    risk_score,
    risk_level,
    predicted_class,
    class_confidence,
    root_cause_service,
    root_cause_service_confidence,
    latency_forecast_ms,
    slo_breach,
    slo_breach_risk,
    top_features,
    model_version,
    inference_succeeded,
    error_message
FROM telemetry.ml_predictions_kafka
WHERE inference_succeeded = 1;
