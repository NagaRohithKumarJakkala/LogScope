import { NextResponse } from "next/server"
import { queryClickHouse, safeTenantId } from "@/lib/api/backend"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const tenantId = safeTenantId(searchParams.get("tenantId"))

    const sql = `
      WITH latest_logs AS (
          SELECT 
              service_name,
              timestamp,
              trace_id,
              span_id,
              severity_text,
              body,
              row_number() OVER (PARTITION BY service_name ORDER BY timestamp DESC) as rn
          FROM telemetry.logs
          WHERE tenant_id = '${tenantId}'
      ),
      metrics AS (
          SELECT 
              service_name,
              countIf(severity_text IN ('ERROR', 'FATAL')) as error_count,
              count() as total_count
          FROM telemetry.logs
          WHERE tenant_id = '${tenantId}' AND timestamp >= now() - INTERVAL 1 HOUR
          GROUP BY service_name
      )
      SELECT 
          ll.service_name,
          ll.timestamp,
          ll.trace_id,
          ll.span_id,
          ll.severity_text,
          ll.body,
          coalesce(m.error_count, 0) as error_count,
          coalesce(m.total_count, 0) as total_count
      FROM latest_logs ll
      LEFT JOIN metrics m ON ll.service_name = m.service_name
      WHERE ll.rn <= 10
      ORDER BY ll.service_name, ll.timestamp DESC
    `

    const result = await queryClickHouse<any>(sql)

    // Group the flattened result into a structured format
    const servicesMap = new Map<string, any>()

    for (const row of result.data) {
      const sName = row.service_name || "unknown"
      
      if (!servicesMap.has(sName)) {
        servicesMap.set(sName, {
          service_name: sName,
          error_count: Number(row.error_count || 0),
          total_count: Number(row.total_count || 0),
          logs: []
        })
      }

      const svc = servicesMap.get(sName)
      svc.logs.push({
        timestamp: row.timestamp,
        trace_id: row.trace_id,
        span_id: row.span_id,
        severity_text: row.severity_text,
        body: row.body
      })
    }

    const services = Array.from(servicesMap.values())

    return NextResponse.json({
      source: "live",
      data: services
    })
  } catch (err: any) {
    console.error("API /api/services error:", err)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
