import { NextResponse } from "next/server"
import { getServerAuthSession } from "@/lib/auth/server"
import { revokeKey } from "@/lib/auth/keys-store"

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function DELETE(_: Request, context: RouteContext) {
  const session = await getServerAuthSession()
  if (!session.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const params = await context.params
  const ok = revokeKey(params.id)
  if (!ok) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  return NextResponse.json({ ok: true })
}
