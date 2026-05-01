import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import {
  AUTH_COOKIE_NAME,
  AUTH_UPSTREAM_TOKEN_COOKIE_NAME,
} from "@/lib/auth/constants"
import { authProvider, customAuthBaseUrl } from "@/lib/auth/session"
import { shouldUseSecureCookies } from "@/lib/auth/cookies"

export async function POST(request: Request) {
  if (authProvider() === "custom") {
    const base = customAuthBaseUrl()
    const jar = await cookies()
    const token = jar.get(AUTH_UPSTREAM_TOKEN_COOKIE_NAME)?.value
    if (base && token) {
      try {
        await fetch(`${base}/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(3000),
        })
      } catch {
        // Ignore upstream logout failures
      }
    }
  }

  const secureCookies = shouldUseSecureCookies(request)
  const res = NextResponse.json({ ok: true })
  res.cookies.set(AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies,
    path: "/",
    maxAge: 0,
  })
  res.cookies.set(AUTH_UPSTREAM_TOKEN_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies,
    path: "/",
    maxAge: 0,
  })
  return res
}
