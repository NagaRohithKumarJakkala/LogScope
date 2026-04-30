import { NextResponse } from "next/server"
import { queryClickHouse, tenantCondition } from "@/lib/api/backend"

export const dynamic = "force-dynamic"

export interface PredictionData {
  service: string
  risk_score: number
  risk_level: string
  predicted_class: string
  class_confidence: number
  root_cause_service: string
  root_cause_service_confidence: number
  latency_forecast_ms: number
  slo_breach: boolean
  slo_breach_risk: number
  top_features: Record<string, number>
  model_version: string
  predicted_at: string
  window_start: string
  window_end: string
}

const MOCK_PREDICTIONS: PredictionData[] = [
  {
    service: "auth-api",
    risk_score: 0.87,
    risk_level: "critical",
    predicted_class: "high_error_rate",
    class_confidence: 0.91,
    root_cause_service: "payment-gateway",
    root_cause_service_confidence: 0.84,
    latency_forecast_ms: 1340,
    slo_breach: true,
    slo_breach_risk: 0.93,
    top_features: { rate_error_rate: 0.42, cat_http_server_error: 0.28, vol_error_count: 0.18, lat_p95_ms: 0.08, dist_severity_entropy: 0.04 },
    model_version: "v1.0.0",
    predicted_at: new Date().toISOString(),
    window_start: new Date(Date.now() - 5 * 60_000).toISOString(),
    window_end: new Date().toISOString(),
  },
  {
    service: "payment-svc",
    risk_score: 0.71,
    risk_level: "high",
    predicted_class: "high_latency",
    class_confidence: 0.78,
    root_cause_service: "cache-layer",
    root_cause_service_confidence: 0.69,
    latency_forecast_ms: 820,
    slo_breach: false,
    slo_breach_risk: 0.62,
    top_features: { lat_p95_ms: 0.51, lat_p99_p50_ratio: 0.21, dep_conn_wait_avg_ms: 0.16, lat_avg_ms: 0.08, vol_event_count: 0.04 },
    model_version: "v1.0.0",
    predicted_at: new Date().toISOString(),
    window_start: new Date(Date.now() - 5 * 60_000).toISOString(),
    window_end: new Date().toISOString(),
  },
]

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const tenantId = searchParams.get("tenantId") || "team-alice"
  const timeRange = parseInt(searchParams.get("timeRange") || "60", 10)    // minutes
  const service = searchParams.get("service") || null
  const minRisk = parseFloat(searchParams.get("minRisk") || "0")
  const tc = tenantCondition(tenantId)

  const serviceFilter = service ? `AND service_name = '${service.replace(/'/g, "''")}'` : ""
  const riskFilter = minRisk > 0 ? `AND risk_score >= ${minRisk}` : ""

  const sql = `
    SELECT
      service_name,
      argMax(risk_score,        predicted_at) AS risk_score,
      argMax(risk_level,        predicted_at) AS risk_level,
      argMax(predicted_class,   predicted_at) AS predicted_class,
      argMax(class_confidence,  predicted_at) AS class_confidence,
      argMax(root_cause_service, predicted_at) AS root_cause_service,
      argMax(root_cause_service_confidence, predicted_at) AS root_cause_service_confidence,
      argMax(latency_forecast_ms, predicted_at) AS latency_forecast_ms,
      argMax(slo_breach,        predicted_at) AS slo_breach,
      argMax(slo_breach_risk,   predicted_at) AS slo_breach_risk,
      argMax(top_features,      predicted_at) AS top_features,
      argMax(model_version,     predicted_at) AS model_version,
      max(predicted_at)                       AS predicted_at,
      argMax(window_start,      predicted_at) AS window_start,
      argMax(window_end,        predicted_at) AS window_end
    FROM telemetry.ml_predictions
    WHERE predicted_at > now() - INTERVAL ${timeRange} MINUTE
      AND ${tc}
      ${serviceFilter}
      ${riskFilter}
      AND inference_succeeded = 1
    GROUP BY service_name
    ORDER BY risk_score DESC
    LIMIT 50
    FORMAT JSON
  `

  try {
    const result = await queryClickHouse<Record<string, unknown>>(sql)

    const predictions: PredictionData[] = result.data.map((row) => {
      let topFeatures: Record<string, number> = {}
      try {
        const raw = row.top_features as string
        topFeatures = JSON.parse(raw) as Record<string, number>
      } catch {
        // keep empty object if JSON parse fails
      }

      return {
        service: String(row.service_name ?? ""),
        risk_score: Number(row.risk_score ?? 0),
        risk_level: String(row.risk_level ?? "unknown"),
        predicted_class: String(row.predicted_class ?? "unknown"),
        class_confidence: Number(row.class_confidence ?? 0),
        root_cause_service: String(row.root_cause_service ?? "unknown"),
        root_cause_service_confidence: Number(row.root_cause_service_confidence ?? 0),
        latency_forecast_ms: Number(row.latency_forecast_ms ?? 0),
        slo_breach: Boolean(Number(row.slo_breach ?? 0)),
        slo_breach_risk: Number(row.slo_breach_risk ?? 0),
        top_features: topFeatures,
        model_version: String(row.model_version ?? ""),
        predicted_at: String(row.predicted_at ?? ""),
        window_start: String(row.window_start ?? ""),
        window_end: String(row.window_end ?? ""),
      }
    })

    return NextResponse.json({ source: "live", data: predictions })
  } catch {
    return NextResponse.json({ source: "mock", data: MOCK_PREDICTIONS })
  }
}
