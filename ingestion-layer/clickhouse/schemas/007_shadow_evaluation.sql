-- ═══════════════════════════════════════════════════════════
-- 007: Shadow Evaluation (Prediction vs Outcome, +15m horizon)
--
-- Goal:
--   Evaluate model quality continuously without affecting production alerts.
--
-- Design:
--   Source stream : telemetry.logs (actual outcomes)
--   Join target   : telemetry.ml_predictions (predictions made 15m earlier)
--   Storage table : telemetry.ml_shadow_eval_events (event-level confusion counts)
--   Metrics view  : telemetry.ml_shadow_metrics_15m (precision/recall over time)
-- ═══════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS telemetry.ml_shadow_eval_events
(
    eval_minute         DateTime,
    tenant_id           LowCardinality(String),
    service_name        LowCardinality(String),
    prediction_id       String,
    predicted_class     LowCardinality(String),
    actual_class        LowCardinality(String),

    tp                  UInt64,
    fp                  UInt64,
    fn                  UInt64,
    tn                  UInt64,
    predicted_positive  UInt64,
    actual_positive     UInt64,
    total_events        UInt64
)
ENGINE = SummingMergeTree
PARTITION BY toYYYYMMDD(eval_minute)
ORDER BY (tenant_id, service_name, eval_minute, prediction_id)
TTL eval_minute + INTERVAL 30 DAY
SETTINGS index_granularity = 8192;


CREATE MATERIALIZED VIEW IF NOT EXISTS telemetry.ml_shadow_eval_events_mv
TO telemetry.ml_shadow_eval_events
AS
SELECT
    toStartOfMinute(l.timestamp) AS eval_minute,
    l.tenant_id,
    l.service_name,
    p.prediction_id,
    p.predicted_class,
    if(l.is_anomalous = 1,
       if(length(l.anomaly_reason) > 0, l.anomaly_reason, 'anomalous'),
       'normal') AS actual_class,

    toUInt64((p.risk_score >= 0.7) AND (l.is_anomalous = 1)) AS tp,
    toUInt64((p.risk_score >= 0.7) AND (l.is_anomalous = 0)) AS fp,
    toUInt64((p.risk_score < 0.7)  AND (l.is_anomalous = 1)) AS fn,
    toUInt64((p.risk_score < 0.7)  AND (l.is_anomalous = 0)) AS tn,
    toUInt64(p.risk_score >= 0.7) AS predicted_positive,
    toUInt64(l.is_anomalous = 1) AS actual_positive,
    toUInt64(1) AS total_events
FROM telemetry.logs AS l
INNER JOIN telemetry.ml_predictions AS p
    ON p.tenant_id = l.tenant_id
   AND p.service_name = l.service_name
   AND p.inference_succeeded = 1
   AND toStartOfInterval(p.window_end, INTERVAL 5 MINUTE)
       = toStartOfInterval(l.timestamp - INTERVAL 15 MINUTE, INTERVAL 5 MINUTE);


CREATE VIEW IF NOT EXISTS telemetry.ml_shadow_metrics_15m AS
SELECT
    eval_minute,
    tenant_id,
    service_name,
    tp,
    fp,
    fn,
    tn,
    predicted_positive,
    actual_positive,
    total_events,
    if(tp + fp > 0, tp / (tp + fp), 0.0) AS precision,
    if(tp + fn > 0, tp / (tp + fn), 0.0) AS recall,
    if(total_events > 0, (tp + tn) / total_events, 0.0) AS accuracy
FROM
(
    SELECT
        eval_minute,
        tenant_id,
        service_name,
        sum(tp) AS tp,
        sum(fp) AS fp,
        sum(fn) AS fn,
        sum(tn) AS tn,
        sum(predicted_positive) AS predicted_positive,
        sum(actual_positive) AS actual_positive,
        sum(total_events) AS total_events
    FROM telemetry.ml_shadow_eval_events
    GROUP BY eval_minute, tenant_id, service_name
);
