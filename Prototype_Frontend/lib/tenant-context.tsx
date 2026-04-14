"use client"

import { createContext, useContext, useState, useEffect, type ReactNode } from "react"
import { fetchTenants } from "@/lib/api/client"

export interface TenantOption {
  id: string
  label: string
  initials: string
}

interface TenantContextValue {
  tenantId: string
  setTenantId: (id: string) => void
  tenantLabel: string
  tenantInitials: string
  tenants: TenantOption[]
}

const TenantContext = createContext<TenantContextValue | null>(null)

const STORAGE_KEY = "idop-tenant-id"

function initialsFromTenantId(tenantId: string): string {
  const parts = tenantId
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .slice(0, 2)
  if (parts.length === 0) return tenantId.slice(0, 2).toUpperCase() || "TN"
  return parts.map((p) => p[0]?.toUpperCase() || "").join("")
}

function labelFromTenantId(tenantId: string): string {
  return tenantId
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function toTenantOption(tenantId: string): TenantOption {
  return {
    id: tenantId,
    label: labelFromTenantId(tenantId),
    initials: initialsFromTenantId(tenantId),
  }
}

export function TenantProvider({ children }: { children: ReactNode }) {
  const [tenantId, setTenantIdState] = useState<string>("default")
  const [tenants, setTenants] = useState<TenantOption[]>([toTenantOption("default")])
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY) || "default"

    const loadTenants = async () => {
      try {
        const result = await fetchTenants()
        const discovered = Array.from(new Set(result.data.map((id) => id.trim()).filter(Boolean)))
        const options = (discovered.length > 0 ? discovered : ["default"]).map(toTenantOption)
        setTenants(options)

        const selected = options.some((t) => t.id === stored) ? stored : options[0].id
        setTenantIdState(selected)
        localStorage.setItem(STORAGE_KEY, selected)
      } catch {
        setTenants([toTenantOption(stored)])
        setTenantIdState(stored)
      } finally {
        setHydrated(true)
      }
    }

    loadTenants()
  }, [])

  const setTenantId = (id: string) => {
    setTenantIdState(id)
    localStorage.setItem(STORAGE_KEY, id)
  }

  const tenant = tenants.find((t) => t.id === tenantId) ?? tenants[0]

  if (!hydrated) return null

  return (
    <TenantContext.Provider
      value={{
        tenantId,
        setTenantId,
        tenantLabel: tenant.label,
        tenantInitials: tenant.initials,
        tenants,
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
