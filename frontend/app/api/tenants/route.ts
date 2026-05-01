import { NextResponse } from "next/server"
import { queryClickHouse, safeTenantId } from "@/lib/api/backend"
import { apiUpstreamError } from "@/app/api/_utils"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const [logsTenants, redTenants] = await Promise.all([
      queryClickHouse<{ tenant_id: string }>(`
        SELECT DISTINCT tenant_id
        FROM telemetry.logs
        WHERE tenant_id != ''
        ORDER BY tenant_id
        LIMIT 200
      `),
      queryClickHouse<{ tenant_id: string }>(`
        SELECT DISTINCT tenant_id
        FROM telemetry.red_metrics_1m
        WHERE tenant_id != ''
        ORDER BY tenant_id
        LIMIT 200
      `),
    ])

    const merged = new Set<string>()
    for (const row of logsTenants.data) merged.add(safeTenantId(row.tenant_id))
    for (const row of redTenants.data) merged.add(safeTenantId(row.tenant_id))

    const tenants = Array.from(merged)
      .filter((t) => t.length > 0)
      .sort((a, b) => a.localeCompare(b))

    return NextResponse.json({
      source: "live",
      data: tenants.length > 0 ? tenants : ["default"],
    })
  } catch (err) {
    return apiUpstreamError("Tenants API", err)
  }
}
