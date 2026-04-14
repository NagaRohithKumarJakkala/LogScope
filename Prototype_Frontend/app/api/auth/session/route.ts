import { NextResponse } from "next/server"
import { getServerAuthSession } from "@/lib/auth/server"

export async function GET() {
  const session = await getServerAuthSession()

  return NextResponse.json({
    authenticated: session.authenticated,
    user: session.username,
  })
}
