import { NextResponse } from "next/server"
import { queryClickHouse, tenantCondition } from "@/lib/api/backend"
import { timeRangeToInterval } from "@/lib/api/config"
import { generateHistogramData, generateTimeLabels } from "@/lib/mock-data"

export const dynamic = "force-dynamic"

/** Generate an IST key "YYYY-MM-DDTHH:MM" for a given JS epoch ms */
function istSlotKey(epochMs: number): string {
  // sv-SE reliably gives "YYYY-MM-DD HH:mm:ss" in any Node version
  return new Date(epochMs)
    .toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" })
    .replace(" ", "T")
    .slice(0, 16) // "YYYY-MM-DDTHH:MM"
}

/** Generate IST "HH:MM" label for display */
function istTimeLabel(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const timeRange = searchParams.get("timeRange") || "6h"
  const tenantId = searchParams.get("tenantId") || "team-alice"
  const interval = timeRangeToInterval(timeRange)
  const tc = tenantCondition(tenantId)

  // Choose bucket size based on range
  const bucketMinutes =
    timeRange === "15m" ? 1
    : timeRange === "1h" ? 5
    : timeRange === "6h" ? 15
    : timeRange === "24h" ? 60
    : 360

  const totalRangeMinutes =
    timeRange === "15m" ? 15
    : timeRange === "1h" ? 60
    : timeRange === "6h" ? 360
    : timeRange === "24h" ? 1440
    : 10080

  const numSlots = Math.round(totalRangeMinutes / bucketMinutes)
  const slotMs = bucketMinutes * 60_000

  try {
    const result = await queryClickHouse(`
      SELECT
        formatDateTime(toStartOfInterval(timestamp, INTERVAL ${bucketMinutes} MINUTE), '%Y-%m-%dT%H:%i:%S', 'Asia/Kolkata') as bucket,
        count() as total,
        countIf(severity_text IN ('ERROR','CRITICAL','FATAL')) as error_count
      FROM telemetry.logs
      WHERE timestamp > now() - INTERVAL ${interval} AND ${tc}
      GROUP BY bucket
      ORDER BY bucket
    `)

    // Build lookup map: "YYYY-MM-DDTHH:MM" → { total, errors }
    const chMap = new Map<string, { total: number; errors: number }>()
    for (const row of result.data as any[]) {
      const key = (row.bucket as string).slice(0, 16)
      chMap.set(key, { total: Number(row.total), errors: Number(row.error_count) })
    }

    // Generate full rolling grid — always ends at "now", no gaps
    const nowMs = Date.now()
    const alignedNow = Math.floor(nowMs / slotMs) * slotMs
    const gridStart = alignedNow - (numSlots - 1) * slotMs

    const bars: { rawTotal: number; isError: boolean; label: string }[] = []
    for (let s = 0; s < numSlots; s++) {
      const slotStartMs = gridStart + s * slotMs
      const key = istSlotKey(slotStartMs)
      const data = chMap.get(key) || { total: 0, errors: 0 }
      bars.push({
        rawTotal: data.total,
        isError: data.total > 0 && data.errors / data.total > 0.1,
        label: istTimeLabel(slotStartMs), // "HH:MM" in IST
      })
    }

    const maxTotal = Math.max(...bars.map((b) => b.rawTotal), 1)
    const normalizedBars = bars.map((b) => ({
      value: Math.round((b.rawTotal / maxTotal) * 100),
      isError: b.isError,
      isPrimary: b.rawTotal / maxTotal > 0.7,
      label: b.label,
    }))

    // Show ~7 evenly-spaced time labels
    const labelStep = Math.max(1, Math.floor(bars.length / 7))
    const timeLabels = bars
      .filter((_, i) => i % labelStep === 0)
      .map((b) => b.label)

    const peak = Math.max(...bars.map((b) => b.rawTotal))
    const peakLabel = `${peak.toLocaleString()} logs peak`

    return NextResponse.json({
      source: "live",
      data: { bars: normalizedBars, timeLabels, peakLabel },
    })
  } catch {
    const bars = generateHistogramData(numSlots)
    const timeLabels = generateTimeLabels(Math.ceil(totalRangeMinutes / 60))
    const peak = Math.max(...bars.map((b) => b.value))

    return NextResponse.json({
      source: "mock",
      data: {
        bars: bars.map((b) => ({ ...b, label: "" })),
        timeLabels,
        peakLabel: `${(peak * 120).toLocaleString()} logs/min peak`,
      },
    })
  }
}
