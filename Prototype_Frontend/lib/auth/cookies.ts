function isLocalHost(host: string): boolean {
  const h = host.toLowerCase()
  return h.startsWith("localhost") || h.startsWith("127.0.0.1")
}

export function shouldUseSecureCookies(request: Request): boolean {
  const force = process.env.AUTH_COOKIE_SECURE
  if (force === "true") return true
  if (force === "false") return false

  const proto = request.headers.get("x-forwarded-proto")
  if (proto && proto.toLowerCase() === "https") return true

  const url = new URL(request.url)
  if (url.protocol === "https:") return true

  const host = request.headers.get("host") || url.host
  if (isLocalHost(host)) return false

  return process.env.NODE_ENV === "production"
}
