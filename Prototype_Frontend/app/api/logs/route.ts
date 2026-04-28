import { NextResponse } from "next/server"
import { queryClickHouse, mapSeverity, formatTimestamp, tenantCondition } from "@/lib/api/backend"
import { timeRangeToInterval } from "@/lib/api/config"
import { apiUpstreamError } from "@/app/api/_utils"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const query = searchParams.get("query") || ""
  const service = searchParams.get("service") || ""
  const level = searchParams.get("level") || ""
  const timeRange = searchParams.get("timeRange") || "6h"
  const limit = Math.min(Number(searchParams.get("limit") || "50"), 500)
  const offset = Math.max(0, Number(searchParams.get("offset") || "0"))
  const interval = timeRangeToInterval(timeRange)

  try {
    const tenantId = searchParams.get("tenantId") || "default"
    const conditions = [`timestamp > now() - INTERVAL ${interval}`, tenantCondition(tenantId), `service_name != 'vm-heartbeat'`]

    if (query) {
      // Parameterize the search - escape single quotes for ClickHouse
      const safeQuery = query.replace(/'/g, "\\'")
      conditions.push(`(body ILIKE '%${safeQuery}%' OR service_name ILIKE '%${safeQuery}%')`)
    }
    if (service) {
      const safeService = service.replace(/'/g, "\\'")
      conditions.push(`service_name ILIKE '%${safeService}%'`)
    }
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

    const where = conditions.join(" AND ")

    const [logsResult, countResult] = await Promise.all([
      queryClickHouse(`
        SELECT
          trace_id,
          span_id,
          formatDateTime(timestamp, '%Y-%m-%dT%H:%i:%S.%f', 'Asia/Kolkata') as ts,
          service_name,
          severity_text,
          body,
          host_name,
          environment,
          duration_ms,
          status_code,
          is_anomalous,
          anomaly_reason,
          error_class
        FROM telemetry.logs
        WHERE ${where}
        ORDER BY timestamp DESC
        LIMIT ${limit} OFFSET ${offset}
      `),
      queryClickHouse(`
        SELECT count() as total
        FROM telemetry.logs
        WHERE ${where}
      `),
    ])

    const logs = (logsResult.data as any[]).map((row, i) => ({
      id: row.span_id || row.trace_id || `log_${i}`,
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
        error_class: row.error_class,
      },
    }))

    const total = Number((countResult.data[0] as any)?.total || logs.length)

    return NextResponse.json({
      source: "live",
      data: { logs, total, limit, offset },
    })
  } catch (err) {
    return apiUpstreamError("Logs API", err)
  }
}
