import { NextResponse } from "next/server"
import { queryClickHouse, mapSeverity, tenantCondition } from "@/lib/api/backend"
import { timeRangeToInterval, timeRangeToPrevInterval } from "@/lib/api/config"
import { apiUpstreamError } from "@/app/api/_utils"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const timeRange = searchParams.get("timeRange") || "24h"
  const tenantId = searchParams.get("tenantId") || "default"
  const interval = timeRangeToInterval(timeRange)
  const prevInterval = timeRangeToPrevInterval(timeRange)
  const tc = tenantCondition(tenantId)

  try {
    const result = await queryClickHouse(`
      SELECT
        replaceRegexpAll(body, '\\\\b[0-9a-fA-F]{8,}\\\\b|\\\\b\\\\d{3,}\\\\b', '*') as pattern,
        any(severity_text) as severity,
        countIf(timestamp > now() - INTERVAL ${interval}) as curr_cnt,
        countIf(timestamp <= now() - INTERVAL ${interval} AND timestamp > now() - INTERVAL ${prevInterval}) as prev_cnt,
        groupUniqArray(10)(service_name) as services,
        formatDateTime(min(timestamp), '%Y-%m-%d %H:%i', 'Asia/Kolkata') as first_seen,
        formatDateTime(max(timestamp), '%Y-%m-%d %H:%i', 'Asia/Kolkata') as last_seen,
        any(body) as sample_message
      FROM telemetry.logs
      WHERE timestamp > now() - INTERVAL ${prevInterval}
      AND ${tc}
      AND body != ''
      GROUP BY pattern
      HAVING curr_cnt >= 3
      ORDER BY curr_cnt DESC
      LIMIT 20
    `)

    const patterns = (result.data as any[]).map((row, i) => {
      const curr = Number(row.curr_cnt || 0)
      const prev = Number(row.prev_cnt || 0)
      const trendPercent = prev > 0 ? Math.round(((curr - prev) / prev) * 100) : (curr > 0 ? 100 : 0)
      const trend: "up" | "down" | "stable" =
        trendPercent > 5 ? "up" : trendPercent < -5 ? "down" : "stable"

      return {
        id: `p${i + 1}`,
        pattern: String(row.pattern).slice(0, 120),
        level: mapSeverity(row.severity),
        count: curr,
        trend,
        trendPercent,
        services: Array.isArray(row.services) ? row.services : [row.services],
        firstSeen: row.first_seen,
        lastSeen: row.last_seen,
        sampleMessage: row.sample_message,
      }
    })

    return NextResponse.json({ source: "live", data: patterns })
  } catch (err) {
    return apiUpstreamError("Log patterns API", err)
  }
}
