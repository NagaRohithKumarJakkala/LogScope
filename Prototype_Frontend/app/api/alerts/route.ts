import { NextResponse } from "next/server"
import {
  getAlertManagerAlerts,
  queryClickHouse,
  tenantCondition,
} from "@/lib/api/backend"
import { apiUpstreamError } from "@/app/api/_utils"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const tenantId = searchParams.get("tenantId") || "default"
  const tc = tenantCondition(tenantId)

  try {
    // ── PRIMARY: tenant-scoped alerts from ClickHouse ingestion layer ──
    const [
      highErrorResult,
      highLatencyResult,
      anomalyResult,
      dlqResult,
      volumeSpikeResult,
      recentBurstResult,
      mlRiskResult,
    ] = await Promise.all([
      // High error rate per service (last 1h)
      queryClickHouse(`
        SELECT
          service_name,
          count() as total,
          countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) as errors,
          if(count() > 0, countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) / count() * 100, 0) as error_rate,
          max(timestamp) as last_seen
        FROM telemetry.logs
        WHERE timestamp > now() - INTERVAL 1 HOUR AND ${tc}
        GROUP BY service_name
        HAVING error_rate > 5
        ORDER BY error_rate DESC
        LIMIT 10
      `),
      // High avg latency per service (last 1h)
      queryClickHouse(`
        SELECT
          service_name,
          avg(duration_ms) as avg_latency,
          max(timestamp) as last_seen
        FROM telemetry.logs
        WHERE timestamp > now() - INTERVAL 1 HOUR AND ${tc}
          AND duration_ms > 0
        GROUP BY service_name
        HAVING avg_latency > 500
        ORDER BY avg_latency DESC
        LIMIT 10
      `),
      // Anomaly detections (last 1h)
      queryClickHouse(`
        SELECT
          service_name,
          count() as anomaly_count,
          max(timestamp) as last_seen
        FROM telemetry.logs
        WHERE timestamp > now() - INTERVAL 1 HOUR AND ${tc}
          AND is_anomalous = 1
        GROUP BY service_name
        HAVING anomaly_count > 0
        ORDER BY anomaly_count DESC
        LIMIT 10
      `),
      // DLQ-like patterns: CRITICAL logs with anomalous flag
      queryClickHouse(`
        SELECT
          service_name,
          count() as dlq_count,
          max(timestamp) as last_seen
        FROM telemetry.logs
        WHERE timestamp > now() - INTERVAL 1 HOUR AND ${tc}
          AND severity_text IN ('CRITICAL','FATAL')
          AND is_anomalous = 1
        GROUP BY service_name
        HAVING dlq_count > 0
        ORDER BY dlq_count DESC
        LIMIT 5
      `),
      // Log volume spike: current hour vs previous hour
      queryClickHouse(`
        SELECT
          service_name,
          countIf(timestamp > now() - INTERVAL 1 HOUR) as current_hour,
          countIf(timestamp > now() - INTERVAL 2 HOUR AND timestamp <= now() - INTERVAL 1 HOUR) as prev_hour,
          if(countIf(timestamp > now() - INTERVAL 2 HOUR AND timestamp <= now() - INTERVAL 1 HOUR) > 0,
             (countIf(timestamp > now() - INTERVAL 1 HOUR) - countIf(timestamp > now() - INTERVAL 2 HOUR AND timestamp <= now() - INTERVAL 1 HOUR)) /
             countIf(timestamp > now() - INTERVAL 2 HOUR AND timestamp <= now() - INTERVAL 1 HOUR) * 100, 0) as spike_pct,
          max(timestamp) as last_seen
        FROM telemetry.logs
        WHERE timestamp > now() - INTERVAL 2 HOUR AND ${tc}
        GROUP BY service_name
        HAVING spike_pct > 100 AND current_hour > 10
        ORDER BY spike_pct DESC
        LIMIT 5
      `),
      // Error burst in last 5 minutes (very recent)
      queryClickHouse(`
        SELECT
          service_name,
          count() as burst_count,
          max(timestamp) as last_seen
        FROM telemetry.logs
        WHERE timestamp > now() - INTERVAL 5 MINUTE AND ${tc}
          AND severity_text IN ('ERROR','CRITICAL','FATAL')
        GROUP BY service_name
        HAVING burst_count > 3
        ORDER BY burst_count DESC
        LIMIT 5
      `),
      // ML-predicted high-risk services (last 1h)
      queryClickHouse(`
        SELECT
          service_name,
          max(predicted_at) as last_seen,
          argMax(risk_score, predicted_at) as risk_score,
          argMax(risk_level, predicted_at) as risk_level,
          argMax(predicted_class, predicted_at) as predicted_class,
          argMax(class_confidence, predicted_at) as class_confidence,
          argMax(slo_breach, predicted_at) as slo_breach,
          argMax(latency_forecast_ms, predicted_at) as latency_forecast_ms
        FROM telemetry.ml_predictions
        WHERE predicted_at > now() - INTERVAL 1 HOUR AND ${tc}
          AND inference_succeeded = 1
        GROUP BY service_name
        HAVING risk_score > 0.7
        ORDER BY risk_score DESC
        LIMIT 10
      `),
    ])

    const alerts: any[] = []

    // Error rate alerts
    for (const row of highErrorResult.data as any[]) {
      const rate = Number(row.error_rate)
      alerts.push({
        id: `ch-err-${row.service_name}`,
        name: "High Error Rate",
        description: `${rate.toFixed(1)}% of requests failed in the last hour (${row.errors} of ${row.total} events)`,
        severity: rate > 20 ? "critical" : "warning",
        status: "firing",
        service: row.service_name,
        condition: `error_rate > 5% over 1h`,
        lastTriggered: row.last_seen,
        enabled: true,
        notificationChannels: ["Slack"],
      })
    }

    // High latency alerts
    for (const row of highLatencyResult.data as any[]) {
      const lat = Math.round(Number(row.avg_latency))
      // Skip if we already have an error alert for this service
      const existing = alerts.find((a) => a.service === row.service_name)
      if (!existing) {
        alerts.push({
          id: `ch-lat-${row.service_name}`,
          name: "High Latency",
          description: `Average response time is ${lat}ms (threshold: 500ms)`,
          severity: lat > 2000 ? "critical" : "warning",
          status: "firing",
          service: row.service_name,
          condition: `avg_latency > 500ms over 1h`,
          lastTriggered: row.last_seen,
          enabled: true,
          notificationChannels: ["Slack", "PagerDuty"],
        })
      }
    }

    // Anomaly alerts
    for (const row of anomalyResult.data as any[]) {
      const cnt = Number(row.anomaly_count)
      const already = alerts.some((a) => a.service === row.service_name && a.name === "Anomaly Detected")
      if (!already) {
        alerts.push({
          id: `ch-anom-${row.service_name}`,
          name: "Anomaly Detected",
          description: `${cnt} anomalous events detected in the last hour`,
          severity: cnt > 50 ? "critical" : "warning",
          status: "firing",
          service: row.service_name,
          condition: `is_anomalous = 1 count > 0 in 1h`,
          lastTriggered: row.last_seen,
          enabled: true,
          notificationChannels: ["Slack"],
        })
      }
    }

    // DLQ / dead-letter alerts
    for (const row of dlqResult.data as any[]) {
      const cnt = Number(row.dlq_count)
      const already = alerts.some((a) => a.service === row.service_name && a.name === "DLQ Messages Detected")
      if (!already) {
        alerts.push({
          id: `ch-dlq-${row.service_name}`,
          name: "DLQ Messages Detected",
          description: `${cnt} critical anomalous events may require manual review`,
          severity: "critical",
          status: "firing",
          service: row.service_name,
          condition: `CRITICAL + is_anomalous in 1h`,
          lastTriggered: row.last_seen,
          enabled: true,
          notificationChannels: ["PagerDuty"],
        })
      }
    }

    // Volume spike alerts
    for (const row of volumeSpikeResult.data as any[]) {
      const pct = Math.round(Number(row.spike_pct))
      const already = alerts.some((a) => a.service === row.service_name && a.name === "Log Volume Spike")
      if (!already) {
        alerts.push({
          id: `ch-spike-${row.service_name}`,
          name: "Log Volume Spike",
          description: `Log volume increased ${pct}% vs previous hour (${row.current_hour} vs ${row.prev_hour} events)`,
          severity: pct > 300 ? "critical" : "warning",
          status: "firing",
          service: row.service_name,
          condition: `volume_change > 100% vs prev hour`,
          lastTriggered: row.last_seen,
          enabled: true,
          notificationChannels: ["Slack"],
        })
      }
    }

    // Recent burst alerts (high urgency)
    for (const row of recentBurstResult.data as any[]) {
      const already = alerts.some((a) => a.service === row.service_name && a.name === "Error Burst")
      if (!already) {
        alerts.push({
          id: `ch-burst-${row.service_name}`,
          name: "Error Burst",
          description: `${row.burst_count} errors in the last 5 minutes — possible incident in progress`,
          severity: "critical",
          status: "firing",
          service: row.service_name,
          condition: `error_count > 3 in 5m`,
          lastTriggered: row.last_seen,
          enabled: true,
          notificationChannels: ["PagerDuty", "Slack"],
        })
      }
    }

    // ML prediction alerts (proactive risk-based)
    for (const row of mlRiskResult.data as any[]) {
      const risk = Number(row.risk_score)
      const confidence = Number(row.class_confidence)
      const riskLevel = String(row.risk_level || "high")
      const predictedClass = String(row.predicted_class || "unknown")
      const rootCauseService = String(row.root_cause_service || "unknown")
      const forecastMs = Math.round(Number(row.latency_forecast_ms || 0))
      const sloBreach = Number(row.slo_breach || 0) === 1

      const already = alerts.some((a) => a.service === row.service_name && a.name === "ML Risk Prediction")
      if (!already) {
        alerts.push({
          id: `ch-ml-${row.service_name}`,
          name: "ML Risk Prediction",
          description: `${(risk * 100).toFixed(0)}% incident risk predicted (${riskLevel}) — likely cause: ${predictedClass} (${(confidence * 100).toFixed(0)}% confidence), root service: ${rootCauseService}, forecast p95: ${forecastMs}ms${sloBreach ? " (SLO breach risk)" : ""}`,
          severity: risk >= 0.85 ? "critical" : "warning",
          status: "firing",
          service: row.service_name,
          condition: `risk_score > 0.7 over 1h`,
          lastTriggered: row.last_seen,
          enabled: true,
          notificationChannels: risk >= 0.85 ? ["PagerDuty", "Slack"] : ["Slack"],
        })
      }
    }

    // ── SUPPLEMENTARY: system-level AlertManager alerts (not tenant-specific) ──
    try {
      const amAlerts = await getAlertManagerAlerts()
      for (const [i, a] of (amAlerts as any[]).entries()) {
        alerts.push({
          id: `am-${i}`,
          name: a.labels?.alertname || `System Alert ${i}`,
          description: a.annotations?.description || a.annotations?.summary || "System-level alert",
          severity: mapAmSeverity(a.labels?.severity),
          status: a.status?.state === "active" ? "firing" : "resolved",
          service: a.labels?.service || a.labels?.job || "system",
          condition: a.annotations?.summary || a.labels?.alertname || "",
          lastTriggered: a.startsAt || null,
          enabled: !a.status?.silencedBy?.length,
          notificationChannels: a.receivers?.map((r: any) => r.name) || ["default"],
        })
      }
    } catch {
      // AlertManager optional
    }

    if (alerts.length > 0) {
      return NextResponse.json({ source: "live", data: alerts })
    }

    // All healthy — return empty resolved state instead of mock
    return NextResponse.json({
      source: "live",
      data: [{
        id: "all-clear",
        name: "All Systems Healthy",
        description: "No active alerts for this tenant in the last hour",
        severity: "info",
        status: "resolved",
        service: tenantId,
        condition: "monitoring active",
        lastTriggered: new Date().toISOString(),
        enabled: true,
        notificationChannels: [],
      }],
    })
  } catch (err) {
    return apiUpstreamError("Alerts API", err)
  }
}

function mapAmSeverity(s?: string): "critical" | "warning" | "info" {
  if (!s) return "info"
  const lower = s.toLowerCase()
  if (lower === "critical" || lower === "fatal" || lower === "error") return "critical"
  if (lower === "warning" || lower === "warn") return "warning"
  return "info"
}
