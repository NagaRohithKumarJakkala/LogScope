import type { NextRequest } from "next/server"
import { NextResponse } from "next/server"
import {
  AUTH_COOKIE_NAME,
  AUTH_UPSTREAM_TOKEN_COOKIE_NAME,
} from "@/lib/auth/constants"

export function middleware(request: NextRequest) {
  if (!request.nextUrl.pathname.startsWith("/settings")) {
    return NextResponse.next()
  }

  const localToken = request.cookies.get(AUTH_COOKIE_NAME)?.value
  const upstreamToken = request.cookies.get(AUTH_UPSTREAM_TOKEN_COOKIE_NAME)?.value
  if (localToken || upstreamToken) {
    return NextResponse.next()
  }

  const loginUrl = new URL("/login", request.url)
  loginUrl.searchParams.set("next", request.nextUrl.pathname)
  return NextResponse.redirect(loginUrl)
}

export const config = {
  matcher: ["/settings/:path*"],
}
