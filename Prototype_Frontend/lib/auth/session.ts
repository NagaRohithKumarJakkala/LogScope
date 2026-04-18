import { createHmac, timingSafeEqual } from "node:crypto"
import { AUTH_SESSION_MAX_AGE_SECONDS } from "@/lib/auth/constants"

export type AuthProvider = "local" | "custom"

export function authProvider(): AuthProvider {
  const raw = (process.env.AUTH_PROVIDER || "local").toLowerCase()
  return raw === "custom" ? "custom" : "local"
}

export function customAuthBaseUrl(): string {
  return (process.env.AUTH_BACKEND_URL || "").replace(/\/$/, "")
}

function authSecret(): string {
  return process.env.AUTH_SECRET || "change-me-in-env"
}

export function configuredUsername(): string {
  return process.env.AUTH_USERNAME || "admin"
}

export function configuredPassword(): string {
  return process.env.AUTH_PASSWORD || "admin"
}

function signPayload(payload: string): string {
  return createHmac("sha256", authSecret()).update(payload).digest("base64url")
}

export function createSessionToken(username: string): string {
  const expiresAt = Math.floor(Date.now() / 1000) + AUTH_SESSION_MAX_AGE_SECONDS
  const payload = `${username}:${expiresAt}`
  const signature = signPayload(payload)
  return `${payload}.${signature}`
}

export function verifySessionToken(token: string | undefined): { valid: boolean; username?: string } {
  if (!token) return { valid: false }

  const sep = token.lastIndexOf(".")
  if (sep <= 0) return { valid: false }

  const payload = token.slice(0, sep)
  const providedSig = token.slice(sep + 1)
  const expectedSig = signPayload(payload)

  const providedBuf = Buffer.from(providedSig)
  const expectedBuf = Buffer.from(expectedSig)
  if (providedBuf.length !== expectedBuf.length) return { valid: false }
  if (!timingSafeEqual(providedBuf, expectedBuf)) return { valid: false }

  const payloadSep = payload.lastIndexOf(":")
  if (payloadSep <= 0) return { valid: false }

  const username = payload.slice(0, payloadSep)
  const expiresAt = Number(payload.slice(payloadSep + 1))
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return { valid: false }
  }

  return { valid: true, username }
}
