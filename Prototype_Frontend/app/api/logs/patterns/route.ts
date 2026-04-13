import { NextResponse } from "next/server"
import { queryClickHouse, mapSeverity, tenantCondition } from "@/lib/api/backend"
import { timeRangeToInterval } from "@/lib/api/config"
import { SAMPLE_PATTERNS } from "@/lib/mock-data"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const timeRange = searchParams.get("timeRange") || "24h"
  const tenantId = searchParams.get("tenantId") || "team-alice"
  const interval = timeRangeToInterval(timeRange)
  const tc = tenantCondition(tenantId)

  try {
    const result = await queryClickHouse(`
      SELECT
        replaceRegexpAll(body, '\\\\b[0-9a-fA-F]{8,}\\\\b|\\\\b\\\\d{3,}\\\\b', '*') as pattern,
        any(severity_text) as severity,
        count() as cnt,
        groupUniqArray(10)(service_name) as services,
        formatDateTime(min(timestamp), '%Y-%m-%d %H:%i', 'Asia/Kolkata') as first_seen,
        formatDateTime(max(timestamp), '%Y-%m-%d %H:%i', 'Asia/Kolkata') as last_seen,
        any(body) as sample_message
      FROM telemetry.logs
      WHERE timestamp > now() - INTERVAL ${interval}
      AND ${tc}
      AND body != ''
      GROUP BY pattern
      HAVING cnt >= 3
      ORDER BY cnt DESC
      LIMIT 20
    `)

    const patterns = (result.data as any[]).map((row, i) => ({
      id: `p${i + 1}`,
      pattern: String(row.pattern).slice(0, 120),
      level: mapSeverity(row.severity),
      count: Number(row.cnt),
      trend: (Number(row.cnt) > 100 ? "up" : Number(row.cnt) > 20 ? "stable" : "down") as "up" | "down" | "stable",
      trendPercent: Math.floor(Math.random() * 30) - 10,
      services: Array.isArray(row.services) ? row.services : [row.services],
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
      sampleMessage: row.sample_message,
    }))

    return NextResponse.json({ source: "live", data: patterns })
  } catch {
    return NextResponse.json({ source: "mock", data: SAMPLE_PATTERNS })
  }
}
