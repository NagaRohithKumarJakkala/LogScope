-- ═══════════════════════════════════════════════════════════
-- 009: Compatibility Schema Evolution
--
-- Purpose:
--   Keep backward-compatible schema updates for existing deployments.
--   removed ml-enrichment
-- ═══════════════════════════════════════════════════════════

-- Backward-compatible schema evolution for existing deployments.
ALTER TABLE telemetry_staging.kafka_telemetry_cold
    ADD COLUMN IF NOT EXISTS anomaly_score Float64
    AFTER ml_features;

ALTER TABLE telemetry.logs
    ADD COLUMN IF NOT EXISTS anomaly_score Float64 CODEC(ZSTD(1))
    AFTER ml_features;

-- removed ml-enrichment
