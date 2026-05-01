import { NextResponse } from "next/server"

export function apiUpstreamError(scope: string, error: unknown) {
  const detail = error instanceof Error ? error.message : "unknown upstream error"
  return NextResponse.json(
    {
      error: `${scope} unavailable`,
      detail,
    },
    { status: 502 }
  )
}
