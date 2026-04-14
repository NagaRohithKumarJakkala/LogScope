import { cookies } from "next/headers"
import {
  AUTH_COOKIE_NAME,
  AUTH_UPSTREAM_TOKEN_COOKIE_NAME,
} from "@/lib/auth/constants"
import { authProvider, customAuthBaseUrl, verifySessionToken } from "@/lib/auth/session"

export interface AuthSession {
  authenticated: boolean
  username: string | null
}

export async function getServerAuthSession(): Promise<AuthSession> {
  const jar = await cookies()

  if (authProvider() === "local") {
    const token = jar.get(AUTH_COOKIE_NAME)?.value
    const session = verifySessionToken(token)
    return {
      authenticated: session.valid,
      username: session.valid ? session.username || null : null,
    }
  }

  const upstreamToken = jar.get(AUTH_UPSTREAM_TOKEN_COOKIE_NAME)?.value
  if (!upstreamToken) {
    return { authenticated: false, username: null }
  }

  const base = customAuthBaseUrl()
  if (!base) {
    return { authenticated: false, username: null }
  }

  try {
    const res = await fetch(`${base}/session`, {
      headers: { Authorization: `Bearer ${upstreamToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return { authenticated: false, username: null }

    const body = await res.json().catch(() => ({}))
    const username =
      typeof body?.user?.username === "string"
        ? body.user.username
        : typeof body?.username === "string"
          ? body.username
          : null

    return { authenticated: true, username }
  } catch {
    return { authenticated: false, username: null }
  }
}
