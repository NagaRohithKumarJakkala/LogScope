import { NextResponse } from "next/server"
import { queryClickHouse, mapSeverity, formatTimestamp, tenantCondition } from "@/lib/api/backend"
import { timeRangeToInterval } from "@/lib/api/config"
import { SAMPLE_TRACES } from "@/lib/mock-data"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const timeRange = searchParams.get("timeRange") || "1h"
  const status = searchParams.get("status") || "all"
  const search = searchParams.get("search") || ""
  const interval = timeRangeToInterval(timeRange)

  try {
    const tenantId = searchParams.get("tenantId") || "team-alice"
    const conditions = [
      `timestamp > now() - INTERVAL ${interval}`,
      "trace_id != ''",
      tenantCondition(tenantId),
    ]

    if (search) {
      const safe = search.replace(/'/g, "\\'")
      conditions.push(`(body ILIKE '%${safe}%' OR service_name ILIKE '%${safe}%')`)
    }

    const where = conditions.join(" AND ")

    // Get trace summaries
    const tracesResult = await queryClickHouse(`
      SELECT
        trace_id,
        any(body) as name,
        any(service_name) as service,
        dateDiff('millisecond', min(timestamp), max(timestamp)) as duration,
        if(countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) > 0, 'error', 'ok') as status,
        formatDateTime(min(timestamp), '%Y-%m-%dT%H:%i:%SZ') as start_time,
        count() as span_count
      FROM telemetry.logs
      WHERE ${where}
      GROUP BY trace_id
      HAVING span_count >= 1
      ORDER BY start_time DESC
      LIMIT 30
    `)

    let traces = (tracesResult.data as any[]).map((row) => ({
      id: row.trace_id,
      name: row.name || `Trace ${row.trace_id.substring(0, 8)}`,
      service: row.service,
      duration: Math.max(Number(row.duration), 1),
      status: row.status as "ok" | "error",
      timestamp: row.start_time,
      spanCount: Number(row.span_count),
      spans: [] as any[],
    }))

    if (status !== "all") {
      traces = traces.filter((t) => t.status === status)
    }

    // Fetch spans for the first 10 traces
    const traceIds = traces.slice(0, 10).map((t) => t.id)
    if (traceIds.length > 0) {
      const idsStr = traceIds.map((id) => `'${id.replace(/'/g, "")}'`).join(",")
      const spansResult = await queryClickHouse(`
        SELECT
          trace_id,
          span_id,
          body as name,
          service_name as service,
          if(duration_ms > 0, duration_ms, 1) as duration,
          severity_text,
          timestamp
        FROM telemetry.logs
        WHERE trace_id IN (${idsStr})
        ORDER BY trace_id, timestamp
      `)

      // Group spans by trace_id, calculate relative offsets
      const spansByTrace = new Map<string, any[]>()
      for (const row of spansResult.data as any[]) {
        const tid = (row as any).trace_id
        if (!spansByTrace.has(tid)) spansByTrace.set(tid, [])
        spansByTrace.get(tid)!.push(row)
      }

      for (const trace of traces) {
        const spans = spansByTrace.get(trace.id) || []
        if (spans.length === 0) continue

        const traceStart = new Date(spans[0].timestamp).getTime()
        trace.spans = spans.map((s: any, i: number) => {
          const spanStart = new Date(s.timestamp).getTime()
          return {
            id: s.span_id || `span_${i}`,
            name: s.name || `${s.service} operation`,
            service: s.service,
            duration: Math.max(Number(s.duration), 1),
            start: Math.max(0, spanStart - traceStart),
            status: (["ERROR", "CRITICAL", "FATAL"].includes(s.severity_text) ? "error" : "ok") as "ok" | "error",
          }
        })

        // Recalculate trace duration from spans
        if (trace.spans.length > 0) {
          trace.duration = Math.max(
            trace.duration,
            Math.max(...trace.spans.map((s: any) => s.start + s.duration))
          )
        }
      }
    }

    return NextResponse.json({ source: "live", data: traces })
  } catch {
    let mockTraces = [...SAMPLE_TRACES]
    if (status !== "all") {
      mockTraces = mockTraces.filter((t) => t.status === status)
    }
    if (search) {
      const q = search.toLowerCase()
      mockTraces = mockTraces.filter(
        (t) => t.name.toLowerCase().includes(q) || t.service.toLowerCase().includes(q)
      )
    }
    return NextResponse.json({ source: "mock", data: mockTraces })
  }
}
