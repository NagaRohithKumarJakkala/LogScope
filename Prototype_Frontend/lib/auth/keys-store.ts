import { randomBytes } from "node:crypto"

export interface StoredApiKey {
  id: string
  name: string
  created: string
  lastUsed: string
  key: string
  active: boolean
}

const keys = new Map<string, StoredApiKey>()

function nowIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

function makeId(): string {
  return `k_${randomBytes(6).toString("hex")}`
}

function makeKeyMaterial(): string {
  return `sk_live_${randomBytes(12).toString("hex")}`
}

function masked(value: string): string {
  const visible = value.slice(-4)
  return `${value.slice(0, 7)}****-****-****-${visible}`
}

const seed = [
  { name: "Production Key", created: "2026-03-15", lastUsed: "2 hours ago" },
  { name: "Development Key", created: "2026-02-01", lastUsed: "5 days ago" },
]

for (const row of seed) {
  const raw = makeKeyMaterial()
  const id = makeId()
  keys.set(id, {
    id,
    name: row.name,
    created: row.created,
    lastUsed: row.lastUsed,
    key: masked(raw),
    active: true,
  })
}

export function listKeys(): StoredApiKey[] {
  return Array.from(keys.values())
}

export function createKey(name: string): StoredApiKey {
  const raw = makeKeyMaterial()
  const id = makeId()
  const key: StoredApiKey = {
    id,
    name,
    created: nowIsoDate(),
    lastUsed: "never",
    key: masked(raw),
    active: true,
  }
  keys.set(id, key)
  return key
}

export function revokeKey(id: string): boolean {
  return keys.delete(id)
}
