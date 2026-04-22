import { NextResponse } from "next/server"
import { queryClickHouse, formatTimestamp } from "@/lib/api/backend"
import { apiUpstreamError } from "@/app/api/_utils"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const result = await queryClickHouse(`
      SELECT 
        host_name as vm_id, 
        environment as env, 
        max(timestamp) as last_seen
      FROM telemetry.logs
      WHERE timestamp > now() - INTERVAL 1 HOUR 
        AND event_type = 'vm_heartbeat'
      GROUP BY host_name, environment
      ORDER BY last_seen DESC
    `)

    const vms = (result.data as any[]).map((row) => {
      // Calculate how many seconds ago we last saw this VM
      const lastSeenTs = new Date(row.last_seen + "Z").getTime()
      const now = Date.now()
      // Clickhouse usually returns UTC timestamps, so we calculate difference
      const diffSeconds = Math.max(0, (now - lastSeenTs) / 1000)

      return {
        id: row.vm_id,
        environment: row.env,
        lastSeen: formatTimestamp(row.last_seen),
        isAlive: diffSeconds < 120, // Alive if seen in the last 2 minutes
      }
    })

    return NextResponse.json({
      source: "live",
      data: { vms },
    })
  } catch (err) {
    return apiUpstreamError("Edge Health API", err)
  }
}
