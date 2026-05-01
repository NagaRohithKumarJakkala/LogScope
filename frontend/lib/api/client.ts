// Client-side API layer — calls Next.js API routes which proxy to backend services
// Each function returns { source: 'live' | 'mock', ...data }

import type { LogEntry } from "@/components/logs/log-row"
import type { DashboardStat } from "@/lib/mock-data"

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ApiResponse<T> {
  source: "live" | "mock"
  data: T
}

export interface DashboardData {
  stats: DashboardStat[]
  throughput: { time: string; cold: number; hot: number; dlq: number }[]
  serviceHealth: {
    name: string
    uptime: number
    requests: number
    errors: number
    latency: number
  }[]
  vmHealth: {
    name: string
    environment: string
    state: "up" | "degraded" | "down"
    lastSeen: string
    lastSeenEpochMs: number
    ageSeconds: number
    observedEvents: number
  }[]
  recentActivity: {
    time: string
    event: string
    type: "success" | "error" | "info"
  }[]
}

export interface LogsResponse {
  logs: LogEntry[]
  total: number
  limit?: number
  offset?: number
  cursor?: string
}

export interface HistogramData {
  bars: { value: number; isError?: boolean; isPrimary?: boolean; label?: string }[]
  timeLabels: string[]
  peakLabel: string
}

export interface PatternData {
  id: string
  pattern: string
  level: string
  count: number
  trend: "up" | "down" | "stable"
  trendPercent: number
  services: string[]
  firstSeen: string
  lastSeen: string
  sampleMessage: string
}

export interface MetricsData {
  cpu: { time: string; value: number }[]
  memory: { time: string; value: number }[]
  requests: { time: string; success: number; error: number }[]
  latency: { time: string; p50: number; p95: number; p99: number }[]
  summary: {
    cpuUsage: number
    cpuChange: number
    memoryUsage: number
    memoryChange: number
    requestRate: string
    requestChange: number
    avgLatency: number
    latencyChange: number
  }
  serviceHealth: {
    name: string
    status: "healthy" | "degraded" | "down"
    requests: string
    errorRate: string
    latency: string
  }[]
}

export interface TraceData {
  id: string
  name: string
  service: string
  duration: number
  status: "ok" | "error"
  timestamp: string
  spanCount: number
  spans: {
    id: string
    name: string
    service: string
    duration: number
    start: number
    status: "ok" | "error"
  }[]
}

export interface AlertData {
  id: string
  name: string
  description: string
  severity: "critical" | "warning" | "info"
  status: "firing" | "resolved" | "pending"
  service: string
  condition: string
  lastTriggered: string | null
  enabled: boolean
  notificationChannels: string[]
}

export interface HealthStatus {
  services: {
    name: string
    healthy: boolean
    latencyMs: number
  }[]
}

// ─── API Functions ───────────────────────────────────────────────────────────

function getCurrentTenantId(): string {
  try {
    return localStorage.getItem("idop-tenant-id") || "default"
  } catch {
    return "default"
  }
}

async function apiFetch<T>(path: string, params?: Record<string, string>): Promise<ApiResponse<T>> {
  const url = new URL(path, window.location.origin)
  // Always attach tenant_id
  url.searchParams.set("tenantId", getCurrentTenantId())
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v) url.searchParams.set(k, v)
    }
  }
  const res = await fetch(url.toString(), {
    cache: "no-store",
  })
  if (!res.ok) throw new Error(`API ${res.status}: ${path}`)
  return res.json()
}

export async function fetchDashboard(timeRange: string): Promise<ApiResponse<DashboardData>> {
  return apiFetch("/api/dashboard", { timeRange })
}

export async function fetchLogs(params: {
  query?: string
  service?: string
  level?: string
  timeRange?: string
  limit?: string
  offset?: string
}): Promise<ApiResponse<LogsResponse>> {
  return apiFetch("/api/logs", params)
}

export async function fetchLogsHistogram(timeRange?: string): Promise<ApiResponse<HistogramData>> {
  return apiFetch("/api/logs/histogram", { timeRange: timeRange || "6h" })
}

export async function fetchLiveLogs(params?: {
  since?: string
  level?: string
  service?: string
}): Promise<ApiResponse<LogsResponse>> {
  return apiFetch("/api/logs/live", {
    since: params?.since || "",
    level: params?.level || "",
    service: params?.service || "",
  })
}

export async function fetchPatterns(timeRange?: string): Promise<ApiResponse<PatternData[]>> {
  return apiFetch("/api/logs/patterns", { timeRange: timeRange || "24h" })
}

export async function fetchMetrics(timeRange: string): Promise<ApiResponse<MetricsData>> {
  return apiFetch("/api/metrics", { timeRange })
}

export async function fetchTraces(params: {
  timeRange?: string
  status?: string
  search?: string
}): Promise<ApiResponse<TraceData[]>> {
  return apiFetch("/api/traces", params)
}

export async function fetchAlerts(): Promise<ApiResponse<AlertData[]>> {
  return apiFetch("/api/alerts")
}

export async function fetchHealth(): Promise<ApiResponse<HealthStatus>> {
  return apiFetch("/api/health")
}

export async function fetchTenants(): Promise<ApiResponse<string[]>> {
  const res = await fetch("/api/tenants", { cache: "no-store" })
  if (!res.ok) throw new Error(`API ${res.status}: /api/tenants`)
  return res.json()
}
