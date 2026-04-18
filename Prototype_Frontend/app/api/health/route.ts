import { NextResponse } from "next/server"
import { checkAllServices } from "@/lib/api/backend"
import { apiUpstreamError } from "@/app/api/_utils"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const services = await checkAllServices()
    return NextResponse.json({
      source: "live",
      data: { services },
    })
  } catch (err) {
    return apiUpstreamError("Health API", err)
  }
}
