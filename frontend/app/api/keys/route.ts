import { NextResponse } from "next/server"
import { createKey, listKeys } from "@/lib/auth/keys-store"
import { getServerAuthSession } from "@/lib/auth/server"

export async function GET() {
  const session = await getServerAuthSession()
  if (!session.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  return NextResponse.json({ data: listKeys() })
}

export async function POST(request: Request) {
  const session = await getServerAuthSession()
  if (!session.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await request.json().catch(() => ({}))
  const name = typeof body?.name === "string" && body.name.trim().length > 0
    ? body.name.trim().slice(0, 80)
    : "Generated Key"

  const key = createKey(name)
  return NextResponse.json({ data: key }, { status: 201 })
}
