"use client"

import { createContext, useContext, useState, useEffect, type ReactNode } from "react"

export const TENANTS = [
  { id: "team-alice", label: "Team Alice", initials: "TA" },
  { id: "team-bob", label: "Team Bob", initials: "TB" },
  { id: "team-charlie", label: "Team Charlie", initials: "TC" },
  { id: "team-delta", label: "Team Delta", initials: "TD" },
  { id: "team-echo", label: "Team Echo", initials: "TE" },
] as const

export type TenantId = (typeof TENANTS)[number]["id"]

interface TenantContextValue {
  tenantId: TenantId
  setTenantId: (id: TenantId) => void
  tenantLabel: string
  tenantInitials: string
}

const TenantContext = createContext<TenantContextValue | null>(null)

const STORAGE_KEY = "idop-tenant-id"

export function TenantProvider({ children }: { children: ReactNode }) {
  const [tenantId, setTenantIdState] = useState<TenantId>("team-alice")
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored && TENANTS.some((t) => t.id === stored)) {
      setTenantIdState(stored as TenantId)
    }
    setHydrated(true)
  }, [])

  const setTenantId = (id: TenantId) => {
    setTenantIdState(id)
    localStorage.setItem(STORAGE_KEY, id)
  }

  const tenant = TENANTS.find((t) => t.id === tenantId) ?? TENANTS[0]

  if (!hydrated) return null

  return (
    <TenantContext.Provider
      value={{
        tenantId,
        setTenantId,
        tenantLabel: tenant.label,
        tenantInitials: tenant.initials,
      }}
    >
      {children}
    </TenantContext.Provider>
  )
}

export function useTenant() {
  const ctx = useContext(TenantContext)
  if (!ctx) throw new Error("useTenant must be used within TenantProvider")
  return ctx
}
