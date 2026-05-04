-- ═══════════════════════════════════════════════════════════
-- 008: Drift Monitoring Reports
-- Written by ml-drift-monitor (Evidently AI) every few minutes.
-- ═══════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS telemetry.ml_drift_reports
(
    observed_at       DateTime64(3),
    window_start      DateTime64(3),
    window_end        DateTime64(3),
    drift_score       Float64,
    drift_detected    UInt8,
    drifted_columns   UInt16,
    total_columns     UInt16,
    report_json       String
)
ENGINE = MergeTree
PARTITION BY toYYYYMMDD(observed_at)
ORDER BY (observed_at)
TTL toDateTime(observed_at) + INTERVAL 30 DAY
SETTINGS index_granularity = 8192;
