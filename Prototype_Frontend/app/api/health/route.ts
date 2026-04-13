import { NextResponse } from "next/server"
import { checkAllServices } from "@/lib/api/backend"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const services = await checkAllServices()
    return NextResponse.json({
      source: "live",
      data: { services },
    })
  } catch {
    return NextResponse.json({
      source: "mock",
      data: {
        services: [
          { name: "ClickHouse", healthy: false, latencyMs: 0 },
          { name: "Vector Aggregator", healthy: false, latencyMs: 0 },
          { name: "Prometheus", healthy: false, latencyMs: 0 },
          { name: "Flink", healthy: false, latencyMs: 0 },
          { name: "Envoy", healthy: false, latencyMs: 0 },
          { name: "Redpanda", healthy: false, latencyMs: 0 },
          { name: "AlertManager", healthy: false, latencyMs: 0 },
        ],
      },
    })
  }
}
