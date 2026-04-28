// Backend service endpoints — server-side only (used by API routes)
// Configured via environment variables, defaults match ingestion-layer docker-compose ports

export const CLICKHOUSE_URL = process.env.CLICKHOUSE_URL || "http://localhost:15011"
export const CLICKHOUSE_USER = process.env.CLICKHOUSE_USER || "default"
export const CLICKHOUSE_PASSWORD = process.env.CLICKHOUSE_PASSWORD || "changeme"
export const PROMETHEUS_URL = process.env.PROMETHEUS_URL || "http://localhost:15014"
export const ALERTMANAGER_URL = process.env.ALERTMANAGER_URL || "http://localhost:15016"
export const VECTOR_HEALTH_URL = process.env.VECTOR_HEALTH_URL || "http://localhost:15003"
export const FLINK_URL = process.env.FLINK_URL || "http://localhost:15013"
export const ENVOY_ADMIN_URL = process.env.ENVOY_ADMIN_URL || "http://localhost:15002"
export const REDPANDA_ADMIN_URL = process.env.REDPANDA_ADMIN_URL || "http://localhost:15009"
export const GRAFANA_URL = process.env.GRAFANA_URL || "http://localhost:15015"
export const MILVUS_HTTP_URL = process.env.MILVUS_HTTP_URL || "http://localhost:9091"
export const ML_SERVICE_URL = process.env.ML_SERVICE_URL || "http://localhost:8000"

export const QUERY_TIMEOUT = 5000
export const HEALTH_TIMEOUT = 2000

export function timeRangeToInterval(timeRange: string): string {
  switch (timeRange) {
    case "15m": return "15 MINUTE"
    case "1h": return "1 HOUR"
    case "6h": return "6 HOUR"
    case "24h": return "24 HOUR"
    case "7d": return "7 DAY"
    case "30d": return "30 DAY"
    default: return "24 HOUR"
  }
}

// Returns an interval string that is 2x the given time range (for previous-period comparison)
export function timeRangeToPrevInterval(timeRange: string): string {
  switch (timeRange) {
    case "15m": return "30 MINUTE"
    case "1h": return "2 HOUR"
    case "6h": return "12 HOUR"
    case "24h": return "48 HOUR"
    case "7d": return "14 DAY"
    case "30d": return "60 DAY"
    default: return "48 HOUR"
  }
}

export function timeRangeToSeconds(timeRange: string): number {
  switch (timeRange) {
    case "15m": return 900
    case "1h": return 3600
    case "6h": return 21600
    case "24h": return 86400
    case "7d": return 604800
    case "30d": return 2592000
    default: return 86400
  }
}
