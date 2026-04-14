import { NextResponse } from "next/server"
import {
  authProvider,
  customAuthBaseUrl,
  configuredPassword,
  configuredUsername,
  createSessionToken,
} from "@/lib/auth/session"
import {
  AUTH_COOKIE_NAME,
  AUTH_SESSION_MAX_AGE_SECONDS,
  AUTH_UPSTREAM_TOKEN_COOKIE_NAME,
} from "@/lib/auth/constants"
import { shouldUseSecureCookies } from "@/lib/auth/cookies"

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const username = typeof body?.username === "string" ? body.username : ""
  const password = typeof body?.password === "string" ? body.password : ""

  let finalUsername = username
  let upstreamToken = ""

  if (authProvider() === "custom") {
    const base = customAuthBaseUrl()
    if (!base) {
      return NextResponse.json({ error: "AUTH_BACKEND_URL is not configured" }, { status: 500 })
    }

    try {
      const upstreamRes = await fetch(`${base}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
        signal: AbortSignal.timeout(5000),
      })

      if (!upstreamRes.ok) {
        return NextResponse.json({ error: "Invalid username or password" }, { status: 401 })
      }

      const upstreamBody = await upstreamRes.json().catch(() => ({}))
      upstreamToken =
        typeof upstreamBody?.token === "string"
          ? upstreamBody.token
          : typeof upstreamBody?.access_token === "string"
            ? upstreamBody.access_token
            : ""

      finalUsername =
        typeof upstreamBody?.user?.username === "string"
          ? upstreamBody.user.username
          : typeof upstreamBody?.username === "string"
            ? upstreamBody.username
            : username

      if (!upstreamToken) {
        return NextResponse.json({ error: "Upstream auth did not return token" }, { status: 502 })
      }
    } catch {
      return NextResponse.json({ error: "Upstream auth service unavailable" }, { status: 502 })
    }
  } else {
    if (username !== configuredUsername() || password !== configuredPassword()) {
      return NextResponse.json({ error: "Invalid username or password" }, { status: 401 })
    }
  }

  const token = createSessionToken(finalUsername)
  const secureCookies = shouldUseSecureCookies(request)
  const res = NextResponse.json({ ok: true })
  res.cookies.set(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies,
    path: "/",
    maxAge: AUTH_SESSION_MAX_AGE_SECONDS,
  })

  if (upstreamToken) {
    res.cookies.set(AUTH_UPSTREAM_TOKEN_COOKIE_NAME, upstreamToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies,
      path: "/",
      maxAge: AUTH_SESSION_MAX_AGE_SECONDS,
    })
  }

  return res
}
