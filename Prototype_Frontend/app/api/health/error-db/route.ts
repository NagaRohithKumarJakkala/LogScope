import { NextResponse } from "next/server"
import { checkErrorDatabaseHealth } from "@/lib/api/backend"
import { apiUpstreamError } from "@/app/api/_utils"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const errorDb = await checkErrorDatabaseHealth()
    return NextResponse.json({
      source: "live",
      data: { errorDb },
    })
  } catch (err) {
    return apiUpstreamError("Error DB health API", err)
  }
}
