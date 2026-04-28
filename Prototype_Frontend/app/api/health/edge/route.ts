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
        formatDateTime(max(timestamp), '%H:%i:%S', 'Asia/Kolkata') as last_seen,
        dateDiff('second', max(timestamp), now()) as age_seconds
      FROM telemetry.logs
      WHERE timestamp > now() - INTERVAL 1 HOUR 
        AND service_name = 'vm-heartbeat'
        AND host_name != ''
        AND host_name != 'unknown'
      GROUP BY host_name, environment
      ORDER BY last_seen DESC
    `)

    const vms = (result.data as any[]).map((row) => {
      const ageSeconds = Math.max(0, Number(row.age_seconds || 0))

      return {
        id: row.vm_id,
        environment: row.env,
        lastSeen: row.last_seen || "unknown",
        ageSeconds,
        isAlive: ageSeconds < 120, // Alive if seen in the last 2 minutes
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
