import { NextResponse } from "next/server"
import { queryClickHouse, checkAllServices, tenantCondition } from "@/lib/api/backend"
import { timeRangeToInterval, timeRangeToPrevInterval } from "@/lib/api/config"
import { apiUpstreamError } from "@/app/api/_utils"

export const dynamic = "force-dynamic"

/** IST "HH:MM" for a given epoch ms â€” matches ClickHouse '%H:%i' with Asia/Kolkata */
function istHHMM(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

/** Build a rolling N-hour grid filled with ClickHouse data (zero where missing) */
function buildThroughputGrid(
  chData: any[],
  totalHours: number,
): { time: string; cold: number; hot: number; dlq: number }[] {
  // ClickHouse returns "HH:MM" labels â€” build a lookup map
  const chMap = new Map<string, { cold: number; hot: number; dlq: number }>()
  for (const row of chData) {
    chMap.set(row.time as string, {
      cold: Number(row.cold),
      hot: Number(row.hot),
      dlq: Number(row.dlq),
    })
  }

  const slotMs = 60 * 60_000 // 1 hour
  const nowMs = Date.now()
  // Align "now" to the current hour's start in UTC (our labels are HH-aligned in IST)
  const alignedNow = Math.floor(nowMs / slotMs) * slotMs

  const slots: { time: string; cold: number; hot: number; dlq: number }[] = []
  for (let i = totalHours - 1; i >= 0; i--) {
    const slotMs_ = alignedNow - i * slotMs
    const label = istHHMM(slotMs_) // "11:00", "12:00" â€” matches ClickHouse output
    const row = chMap.get(label) || { cold: 0, hot: 0, dlq: 0 }
    slots.push({ time: label, ...row })
  }
  return slots
}

function toPct(part: number, total: number): number {
  if (total <= 0) return 100
  const value = (1 - part / total) * 100
  return Math.max(0, Math.min(100, Math.round(value * 100) / 100))
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const timeRange = searchParams.get("timeRange") || "24h"
  const tenantId = searchParams.get("tenantId") || "default"
  const interval = timeRangeToInterval(timeRange)
  const prevInterval = timeRangeToPrevInterval(timeRange)
  const tc = tenantCondition(tenantId)

  const totalHours =
    timeRange === "1h" ? 1
    : timeRange === "6h" ? 6
    : timeRange === "7d" ? 168
    : 24

  try {
    const [statsResult, throughputResult, redMetrics, vmHealthResult, healthResults, prevStatsResult, activityResult] =
      await Promise.all([
        queryClickHouse(`
          SELECT
            count() as total_logs,
            countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) as error_count,
            if(count() > 0, countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) / count() * 100, 0) as error_rate,
            avg(if(duration_ms > 0, duration_ms, null)) as avg_latency,
            count(DISTINCT service_name) as service_count
          FROM telemetry.logs
          WHERE timestamp > now() - INTERVAL ${interval} AND ${tc}
        `),
        queryClickHouse(`
          SELECT
            formatDateTime(toStartOfHour(timestamp), '%H:%i', 'Asia/Kolkata') as time,
            countIf(is_anomalous = 0) as cold,
            countIf(is_anomalous = 1) as hot,
            countIf(severity_text IN ('ERROR','CRITICAL','FATAL') AND is_anomalous = 0) as dlq
          FROM telemetry.logs
          WHERE timestamp > now() - INTERVAL ${interval} AND ${tc}
          GROUP BY time
          ORDER BY time
        `),
        queryClickHouse(`
          SELECT
            service_name as name,
            count() as total_requests,
            countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) as errors,
            avg(if(duration_ms > 0, duration_ms, null)) as avg_latency,
            quantile(0.95)(if(duration_ms > 0, duration_ms, 0)) as p95_latency
          FROM telemetry.logs
          WHERE timestamp > now() - INTERVAL ${interval} AND ${tc}
          GROUP BY service_name
          ORDER BY total_requests DESC
          LIMIT 10
        `),
        queryClickHouse(`
          SELECT
            host_name as name,
            any(environment) as environment,
            count() as observed_events,
            formatDateTime(max(timestamp), '%H:%i:%S', 'Asia/Kolkata') as last_seen,
            toUnixTimestamp(max(timestamp)) * 1000 as last_seen_epoch_ms,
            dateDiff('second', max(timestamp), now()) as age_seconds,
            if(
              dateDiff('second', max(timestamp), now()) <= 90,
              'up',
              if(dateDiff('second', max(timestamp), now()) <= 300, 'degraded', 'down')
            ) as state
          FROM telemetry.logs
          WHERE timestamp > now() - INTERVAL ${interval}
            AND ${tc}
            AND service_name = 'vm-heartbeat'
            AND host_name != ''
            AND host_name != 'unknown'
          GROUP BY host_name
          ORDER BY max(timestamp) DESC
          LIMIT 12
        `),
        checkAllServices(),
        // Previous period for trend computation
        queryClickHouse(`
          SELECT
            count() as total_logs,
            if(count() > 0, countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) / count() * 100, 0) as error_rate,
            avg(if(duration_ms > 0, duration_ms, null)) as avg_latency
          FROM telemetry.logs
          WHERE timestamp > now() - INTERVAL ${prevInterval}
            AND timestamp <= now() - INTERVAL ${interval}
            AND ${tc}
        `),
        // Recent notable events for the activity feed
        queryClickHouse(`
          SELECT
            formatDateTime(timestamp, '%H:%i:%S', 'Asia/Kolkata') as time,
            service_name,
            severity_text,
            substr(body, 1, 90) as body,
            is_anomalous
          FROM telemetry.logs
          WHERE timestamp > now() - INTERVAL 30 MINUTE
            AND ${tc}
            AND (severity_text IN ('ERROR','CRITICAL','FATAL','WARN') OR is_anomalous = 1)
          ORDER BY timestamp DESC
          LIMIT 8
        `),
      ])

    const row = statsResult.data[0] as any
    const totalLogs = Number(row?.total_logs || 0)
    const errorRate = Number(row?.error_rate || 0)
    const avgLatency = Number(row?.avg_latency || 0)
    const serviceCount = Number(row?.service_count || 0)

    // Previous period for trend computation
    const prevRow = (prevStatsResult.data[0] as any) || {}
    const prevLogs = Number(prevRow?.total_logs || 0)
    const prevErrorRate = Number(prevRow?.error_rate || 0)
    const prevLatency = Number(prevRow?.avg_latency || 0)

    function pctChange(curr: number, prev: number): number {
      if (prev === 0) return 0
      return Math.round(((curr - prev) / prev) * 1000) / 10
    }

    const logsTrend = pctChange(totalLogs, prevLogs)
    const errorTrend = pctChange(errorRate, prevErrorRate)
    const latencyTrend = pctChange(avgLatency, prevLatency)

    const stats = [
      {
        title: "Total Logs",
        value: totalLogs > 1_000_000 ? `${(totalLogs / 1_000_000).toFixed(1)}M` : totalLogs > 1000 ? `${(totalLogs / 1000).toFixed(1)}K` : String(totalLogs),
        rawValue: totalLogs,
        description: `Last ${timeRange}`,
        icon: "database",
        trend: logsTrend,
        trendLabel: "vs previous period",
      },
      {
        title: "Error Rate",
        value: `${errorRate.toFixed(2)}%`,
        rawValue: errorRate,
        description: errorRate < 1 ? "Below threshold" : "Above threshold",
        icon: "alert-triangle",
        trend: errorTrend,
        trendLabel: "vs previous period",
      },
      {
        title: "Avg Latency",
        value: `${Math.round(avgLatency)}ms`,
        rawValue: avgLatency,
        description: "P99 across services",
        icon: "activity",
        trend: latencyTrend,
        trendLabel: "vs previous period",
      },
      {
        title: "Services Up",
        value: `${healthResults.filter((s) => s.healthy).length}/${healthResults.length}`,
        rawValue: serviceCount,
        description: healthResults.every((s) => s.healthy) ? "All healthy" : "Some degraded",
        icon: "check-circle",
        trend: 100,
        trendLabel: "uptime",
      },
    ]

    // Rolling hourly grid - zero-filled so chart always extends to current hour
    const throughput = buildThroughputGrid(throughputResult.data as any[], totalHours)

    const serviceHealth = (redMetrics.data as any[]).map((r) => ({
      name: r.name,
      uptime: toPct(Number(r.errors || 0), Number(r.total_requests || 0)),
      requests: Number(r.total_requests),
      errors: Number(r.errors),
      latency: Math.round(Number(r.p95_latency || r.avg_latency || 0)),
    }))

    const vmHealth = (vmHealthResult.data as any[]).map((r) => ({
      name: r.name,
      environment: r.environment || "unknown",
      state: (r.state || "down") as "up" | "degraded" | "down",
      lastSeen: r.last_seen || "unknown",
      lastSeenEpochMs: Number(r.last_seen_epoch_ms || 0),
      ageSeconds: Number(r.age_seconds || 0),
      observedEvents: Number(r.observed_events || 0),
    }))

    // Build activity feed: real events from ClickHouse + health check summary
    const recentActivity: { time: string; event: string; type: "success" | "error" | "info" }[] = []

    // Real log events (errors / anomalies from the last 30 min)
    for (const r of activityResult.data as any[]) {
      const sev = (r.severity_text || "INFO").toUpperCase()
      const isErr = sev === "ERROR" || sev === "CRITICAL" || sev === "FATAL"
      const isAnomaly = Number(r.is_anomalous) === 1
      const label = isAnomaly ? "Anomaly" : isErr ? "Error" : "Warning"
      recentActivity.push({
        time: r.time,
        event: `[${r.service_name}] ${label}: ${(r.body || "-").slice(0, 80)}`,
        type: isErr || isAnomaly ? "error" : "info",
      })
    }

    // Health check summary (compact - not one item per service)
    const unhealthy = healthResults.filter((s) => !s.healthy)
    const healthyCount = healthResults.filter((s) => s.healthy).length
    if (unhealthy.length > 0) {
      recentActivity.push({
        time: "just now",
        event: `${unhealthy.length} service(s) offline: ${unhealthy.map((s) => s.name).join(", ")}`,
        type: "error",
      })
    } else {
      recentActivity.push({
        time: "just now",
        event: `All ${healthyCount} monitored services are reachable`,
        type: "success",
      })
    }

    const downVMs = vmHealth.filter((vm) => vm.state === "down")
    const degradedVMs = vmHealth.filter((vm) => vm.state === "degraded")
    if (downVMs.length > 0) {
      recentActivity.push({
        time: "just now",
        event: `${downVMs.length} VM(s) missed heartbeats: ${downVMs.map((vm) => vm.name).join(", ")}`,
        type: "error",
      })
    } else if (degradedVMs.length > 0) {
      recentActivity.push({
        time: "just now",
        event: `${degradedVMs.length} VM(s) are stale: ${degradedVMs.map((vm) => vm.name).join(", ")}`,
        type: "info",
      })
    } else if (vmHealth.length > 0) {
      recentActivity.push({
        time: "just now",
        event: `All ${vmHealth.length} VM heartbeat checks are fresh`,
        type: "success",
      })
    }

    // Pad to at least 4 items if ClickHouse had no recent errors
    if (recentActivity.length < 3 && totalLogs > 0) {
      recentActivity.push({
        time: "just now",
        event: `Ingested ${totalLogs.toLocaleString()} events in the last ${timeRange}`,
        type: "info",
      })
    }

    return NextResponse.json({
      source: "live",
      data: { stats, throughput, serviceHealth, vmHealth, recentActivity },
    })
  } catch (err) {
    return apiUpstreamError("Dashboard API", err)
  }
}
