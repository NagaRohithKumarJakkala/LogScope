import { NextResponse } from "next/server"
import { queryClickHouse, mapSeverity, formatTimestamp, tenantCondition } from "@/lib/api/backend"
import { apiUpstreamError } from "@/app/api/_utils"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const since = searchParams.get("since") || ""
  const tenantId = searchParams.get("tenantId") || "default"
  const level = searchParams.get("level") || ""
  const service = searchParams.get("service") || ""
  const tc = tenantCondition(tenantId)

  try {
    const conditions = [
      since
        ? `timestamp > parseDateTimeBestEffort('${since.replace(/'/g, "")}') AND ${tc}`
        : `timestamp > now() - INTERVAL 5 MINUTE AND ${tc}`,
      `service_name != 'vm-heartbeat'`,
    ]

    if (level) {
      const levels = level
        .split(",")
        .map((l) => {
          const lt = l.trim().toUpperCase()
          if (lt === "WARN") return "'WARNING','WARN'"
          if (lt === "ERROR") return "'ERROR','CRITICAL','FATAL'"
          return `'${lt}'`
        })
        .join(",")
      conditions.push(`severity_text IN (${levels})`)
    }
    if (service) {
      const safeSvc = service.replace(/'/g, "\\'")
      conditions.push(`service_name ILIKE '%${safeSvc}%'`)
    }

    const where = conditions.join(" AND ")

    const result = await queryClickHouse(`
      SELECT
        trace_id,
        span_id,
        formatDateTime(timestamp, '%Y-%m-%dT%H:%i:%S.%fZ', 'UTC') as cursor,
        formatDateTime(timestamp, '%Y-%m-%dT%H:%i:%S.%f', 'Asia/Kolkata') as ts,
        service_name,
        severity_text,
        body,
        host_name,
        environment,
        duration_ms,
        status_code,
        is_anomalous,
        anomaly_reason
      FROM telemetry.logs
      WHERE ${where}
      ORDER BY timestamp DESC
      LIMIT 50
    `)

    const logs = (result.data as any[]).map((row, i) => ({
      id: row.span_id || row.trace_id || `live_${Date.now()}_${i}`,
      timestamp: formatTimestamp(row.ts),
      service: row.service_name,
      level: mapSeverity(row.severity_text),
      message: row.body,
      metadata: {
        trace_id: row.trace_id,
        span_id: row.span_id,
        host: row.host_name,
        environment: row.environment,
        duration_ms: Number(row.duration_ms),
        status_code: Number(row.status_code),
        is_anomalous: Boolean(Number(row.is_anomalous)),
        anomaly_reason: row.anomaly_reason,
      },
    }))

    return NextResponse.json({
      source: "live",
      data: {
        logs,
        total: logs.length,
        cursor: (result.data as any[])[0]?.cursor,
      },
    })
  } catch (err) {
    return apiUpstreamError("Live logs API", err)
  }
}
