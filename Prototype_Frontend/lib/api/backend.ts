// Server-side backend query helpers — used ONLY by API route handlers
import {
  CLICKHOUSE_URL,
  CLICKHOUSE_USER,
  CLICKHOUSE_PASSWORD,
  PROMETHEUS_URL,
  ALERTMANAGER_URL,
  VECTOR_HEALTH_URL,
  FLINK_URL,
  ENVOY_ADMIN_URL,
  REDPANDA_ADMIN_URL,
  QUERY_TIMEOUT,
  HEALTH_TIMEOUT,
} from "./config"

// ─── ClickHouse ──────────────────────────────────────────────────────────────

export async function queryClickHouse<T = Record<string, unknown>>(
  sql: string
): Promise<{ data: T[]; rows: number; statistics: Record<string, number> }> {
  const url = new URL(CLICKHOUSE_URL)
  url.searchParams.set("default_format", "JSON")
  url.searchParams.set("user", CLICKHOUSE_USER)
  url.searchParams.set("password", CLICKHOUSE_PASSWORD)
  const res = await fetch(url.toString(), {
    method: "POST",
    body: sql,
    headers: { "Content-Type": "text/plain" },
    signal: AbortSignal.timeout(QUERY_TIMEOUT),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`ClickHouse ${res.status}: ${text.slice(0, 200)}`)
  }
  return res.json()
}

export async function clickhouseHealthy(): Promise<boolean> {
  try {
    const url = new URL(`${CLICKHOUSE_URL}/ping`)
    url.searchParams.set("user", CLICKHOUSE_USER)
    url.searchParams.set("password", CLICKHOUSE_PASSWORD)
    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT),
    })
    return res.ok
  } catch {
    return false
  }
}

// ─── Prometheus ──────────────────────────────────────────────────────────────

export async function queryPrometheusInstant(query: string): Promise<any> {
  const url = new URL(`${PROMETHEUS_URL}/api/v1/query`)
  url.searchParams.set("query", query)
  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(QUERY_TIMEOUT),
  })
  if (!res.ok) throw new Error(`Prometheus ${res.status}`)
  const json = await res.json()
  if (json.status !== "success") throw new Error(`Prometheus: ${json.error}`)
  return json.data
}

export async function queryPrometheusRange(
  query: string,
  start: number,
  end: number,
  step: number
): Promise<any> {
  const url = new URL(`${PROMETHEUS_URL}/api/v1/query_range`)
  url.searchParams.set("query", query)
  url.searchParams.set("start", start.toString())
  url.searchParams.set("end", end.toString())
  url.searchParams.set("step", step.toString())
  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(QUERY_TIMEOUT),
  })
  if (!res.ok) throw new Error(`Prometheus ${res.status}`)
  const json = await res.json()
  if (json.status !== "success") throw new Error(`Prometheus: ${json.error}`)
  return json.data
}

// ─── AlertManager ────────────────────────────────────────────────────────────

export async function getAlertManagerAlerts(): Promise<any[]> {
  const res = await fetch(`${ALERTMANAGER_URL}/api/v2/alerts`, {
    signal: AbortSignal.timeout(QUERY_TIMEOUT),
  })
  if (!res.ok) throw new Error(`AlertManager ${res.status}`)
  return res.json()
}

export async function getPrometheusAlertRules(): Promise<any> {
  const res = await fetch(`${PROMETHEUS_URL}/api/v1/rules`, {
    signal: AbortSignal.timeout(QUERY_TIMEOUT),
  })
  if (!res.ok) throw new Error(`Prometheus rules ${res.status}`)
  const json = await res.json()
  if (json.status !== "success") throw new Error(`Prometheus: ${json.error}`)
  return json.data
}

// ─── Service Health ──────────────────────────────────────────────────────────

interface ServiceHealthResult {
  name: string
  healthy: boolean
  latencyMs: number
}

async function checkEndpoint(
  name: string,
  url: string
): Promise<ServiceHealthResult> {
  const start = Date.now()
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(HEALTH_TIMEOUT) })
    return { name, healthy: res.ok, latencyMs: Date.now() - start }
  } catch {
    return { name, healthy: false, latencyMs: Date.now() - start }
  }
}

export async function checkAllServices(): Promise<ServiceHealthResult[]> {
  return Promise.all([
    checkEndpoint("ClickHouse", `${CLICKHOUSE_URL}/ping?user=${CLICKHOUSE_USER}&password=${CLICKHOUSE_PASSWORD}`),
    checkEndpoint("Vector Aggregator", `${VECTOR_HEALTH_URL}/health`),
    checkEndpoint("Prometheus", `${PROMETHEUS_URL}/-/healthy`),
    checkEndpoint("Flink", `${FLINK_URL}/overview`),
    checkEndpoint("Envoy", `${ENVOY_ADMIN_URL}/ready`),
    checkEndpoint("Redpanda", `${REDPANDA_ADMIN_URL}/v1/status/ready`),
    checkEndpoint("AlertManager", `${ALERTMANAGER_URL}/-/healthy`),
  ])
}

// ─── Severity Mapping ────────────────────────────────────────────────────────

export function mapSeverity(
  severityText: string
): "info" | "warn" | "error" | "debug" {
  const s = (severityText || "info").toLowerCase()
  if (s === "warning" || s === "warn") return "warn"
  if (s === "error" || s === "critical" || s === "fatal") return "error"
  if (s === "debug" || s === "trace") return "debug"
  return "info"
}

const IST_LOCALE = "en-IN"
const IST_TZ = "Asia/Kolkata"

/** Format an IST timestamp string (from ClickHouse with Asia/Kolkata TZ) to HH:MM:SS.mmm */
export function formatTimestamp(ts: string): string {
  try {
    // ClickHouse returns IST-formatted string: "2026-04-13T15:30:00.123456"
    // Extract time directly — no Date() conversion needed (avoids local-TZ ambiguity)
    const tPart = ts.includes("T") ? ts.split("T")[1] : ts
    if (!tPart) return ts
    const [hhmmss, frac = "000"] = tPart.split(".")
    return `${hhmmss}.${frac.slice(0, 3).padEnd(3, "0")}`
  } catch {
    return ts
  }
}

/** Format a unix-seconds timestamp to IST HH:MM */
export function formatUnixToIST(epochSec: number): string {
  return new Date(epochSec * 1000).toLocaleTimeString(IST_LOCALE, {
    timeZone: IST_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

// ─── Tenant ID ───────────────────────────────────────────────────────────────

const VALID_TENANTS = new Set([
  "team-alice", "team-bob", "team-charlie", "team-delta", "team-echo",
])

/** Validate and sanitize tenant ID to prevent SQL injection */
export function safeTenantId(raw: string | null): string {
  const id = (raw || "team-alice").replace(/[^a-z0-9-]/gi, "")
  return VALID_TENANTS.has(id) ? id : "team-alice"
}

/** Return the SQL condition fragment for tenant filtering */
export function tenantCondition(tenantId: string): string {
  return `tenant_id = '${safeTenantId(tenantId)}'`
}
