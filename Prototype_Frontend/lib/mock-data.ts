// Centralized mock data layer for IDOP Observability Platform
import type { LogEntry } from "@/components/logs/log-row"
import type { LogLevel } from "@/components/logs/level-badge"

// ─── Services ────────────────────────────────────────────────────────────────
export const SERVICES = [
  "auth-api",
  "data-sync",
  "metrics-worker",
  "ingress-gateway",
  "payment-svc",
  "user-service",
  "notification-hub",
  "cache-layer",
  "analytics-engine",
  "api-gateway",
] as const

export type ServiceName = (typeof SERVICES)[number]

// ─── Dashboard Stats ─────────────────────────────────────────────────────────
export interface DashboardStat {
  title: string
  value: string
  rawValue: number
  description: string
  icon: string
  trend: number
  trendLabel: string
}

export function generateDashboardStats(): DashboardStat[] {
  return [
    {
      title: "Total Logs",
      value: `${(2.1 + Math.random() * 0.6).toFixed(1)}M`,
      rawValue: 2400000 + Math.floor(Math.random() * 200000),
      description: "Last 24 hours",
      icon: "database",
      trend: +(8 + Math.random() * 8).toFixed(1),
      trendLabel: "vs yesterday",
    },
    {
      title: "Error Rate",
      value: `${(0.08 + Math.random() * 0.1).toFixed(2)}%`,
      rawValue: 0.12,
      description: "Below threshold",
      icon: "alert-triangle",
      trend: -(1 + Math.random() * 4),
      trendLabel: "vs yesterday",
    },
    {
      title: "Avg Latency",
      value: `${Math.floor(120 + Math.random() * 60)}ms`,
      rawValue: 142,
      description: "P99 across services",
      icon: "activity",
      trend: -(3 + Math.random() * 8),
      trendLabel: "vs yesterday",
    },
    {
      title: "Services Up",
      value: "24/24",
      rawValue: 24,
      description: "All healthy",
      icon: "check-circle",
      trend: 100,
      trendLabel: "uptime",
    },
  ]
}

// ─── Log Entries ─────────────────────────────────────────────────────────────
const LOG_MESSAGES: Record<LogLevel, string[]> = {
  info: [
    "Request processed successfully in {d}ms",
    "Connection established to cluster_node_{n}",
    "Cache refreshed for key: session_{id}",
    "Batch job completed: {n} rows processed",
    "User session created: usr_{id}",
    "Health check passed for {svc}",
    "Synchronization completed for partition #{n}",
    "Aggregated batch metrics for 'request_duration_seconds'",
  ],
  warn: [
    "Slow query detected on POST /v1/authenticate: {d}ms latency > 200ms threshold",
    "Deprecation Warning: 'grant_type=password' will be disabled in v3.0",
    "High memory usage detected: {n}% of allocated heap",
    "Rate limit approaching: {n}/1000 requests in window",
    "Cache miss rate exceeded threshold: {n}% > 10%",
    "Connection pool utilization at {n}%",
  ],
  error: [
    "Failed to validate JWT: signature_invalid",
    "Database connection timeout after {d}ms",
    "Transaction failed: insufficient funds for account ACC_{n}",
    "Service unavailable: upstream {svc} returned 503",
    "Authentication failed: invalid credentials for usr_{id}",
    "ECONNREFUSED: Connection refused to {svc}:5432",
  ],
  debug: [
    "Processing request payload: {n} bytes",
    "Executing database query: SELECT * FROM users WHERE id={id}",
    "Cache lookup initiated for key: {id}",
    "Validating input parameters for /api/v2/checkout",
    "Serializing response data: {n} records",
    "Push notification queued for delivery: batch_id=NTF_{id}",
  ],
}

function randomId(): string {
  return Math.random().toString(36).substring(2, 10)
}

function fillTemplate(template: string): string {
  return template
    .replace("{d}", String(Math.floor(Math.random() * 500) + 50))
    .replace("{n}", String(Math.floor(Math.random() * 9000) + 100))
    .replace("{id}", randomId())
    .replace("{svc}", SERVICES[Math.floor(Math.random() * SERVICES.length)])
}

export function generateLogEntry(overrides?: Partial<LogEntry>): LogEntry {
  const levels: LogLevel[] = ["info", "info", "info", "warn", "warn", "error", "debug"]
  const level = overrides?.level ?? levels[Math.floor(Math.random() * levels.length)]
  const service = overrides?.service ?? SERVICES[Math.floor(Math.random() * SERVICES.length)]
  const messages = LOG_MESSAGES[level]
  const message = fillTemplate(messages[Math.floor(Math.random() * messages.length)])
  const now = new Date()

  return {
    id: `log_${Date.now()}_${randomId()}`,
    timestamp: `${now.getHours().toString().padStart(2, "0")}:${now.getMinutes().toString().padStart(2, "0")}:${now.getSeconds().toString().padStart(2, "0")}.${now.getMilliseconds().toString().padStart(3, "0")}`,
    service,
    level,
    message,
    metadata: {
      request_id: `req_${randomId()}`,
      duration_ms: Math.floor(Math.random() * 500),
      trace_id: `trace_${randomId()}`,
      host: `node-${Math.floor(Math.random() * 8) + 1}`,
      environment: "production",
    },
    ...overrides,
  }
}

export function generateSampleLogs(count: number = 20): LogEntry[] {
  const base = Date.now()
  return Array.from({ length: count }, (_, i) => {
    const offset = (count - i) * 2000
    const d = new Date(base - offset)
    return generateLogEntry({
      id: `log_${i + 1}`,
      timestamp: `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}:${d.getSeconds().toString().padStart(2, "0")}.${d.getMilliseconds().toString().padStart(3, "0")}`,
    })
  })
}

// ─── Histogram ───────────────────────────────────────────────────────────────
export interface HistogramBar {
  value: number
  isError?: boolean
  isPrimary?: boolean
  label?: string
}

export function generateHistogramData(bars: number = 24): HistogramBar[] {
  return Array.from({ length: bars }, (_, i) => {
    const baseValue = 40 + Math.sin(i / 4) * 30
    const value = Math.max(5, Math.floor(baseValue + Math.random() * 40))
    const isError = Math.random() < 0.08
    const isPrimary = value > 70
    return { value, isError, isPrimary }
  })
}

export function generateTimeLabels(hours: number = 6): string[] {
  const labels: string[] = []
  const now = new Date()
  for (let i = hours; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 60 * 60 * 1000)
    labels.push(d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata", hour12: false }))
  }
  return labels
}

// ─── Metrics ─────────────────────────────────────────────────────────────────
export interface TimeSeriesPoint {
  time: string
  value: number
  [key: string]: string | number
}

export function generateTimeSeries(
  points: number,
  base: number,
  variance: number,
  key: string = "value"
): TimeSeriesPoint[] {
  return Array.from({ length: points }, (_, i) => ({
    time: `${i.toString().padStart(2, "0")}:00`,
    [key]: Math.max(0, Math.floor(base + (Math.random() - 0.5) * variance * 2)),
  })) as TimeSeriesPoint[]
}

export function generateRequestData(points: number = 24) {
  return Array.from({ length: points }, (_, i) => ({
    time: `${i.toString().padStart(2, "0")}:00`,
    success: Math.floor(Math.random() * 1000) + 2000,
    error: Math.floor(Math.random() * 50) + 10,
  }))
}

export function generateLatencyData(points: number = 24) {
  return Array.from({ length: points }, (_, i) => ({
    time: `${i.toString().padStart(2, "0")}:00`,
    p50: Math.floor(Math.random() * 50) + 20,
    p95: Math.floor(Math.random() * 100) + 100,
    p99: Math.floor(Math.random() * 150) + 200,
  }))
}

// ─── Traces ──────────────────────────────────────────────────────────────────
export interface Span {
  id: string
  name: string
  service: string
  duration: number
  start: number
  status: "ok" | "error"
}

export interface Trace {
  id: string
  name: string
  service: string
  duration: number
  status: "ok" | "error"
  timestamp: string
  spans: Span[]
}

export const SAMPLE_TRACES: Trace[] = [
  {
    id: "trace-001",
    name: "POST /api/checkout",
    service: "payment-gateway",
    duration: 245,
    status: "error",
    timestamp: "2026-04-12T14:23:15Z",
    spans: [
      { id: "s1", name: "HTTP POST /api/checkout", service: "api-gateway", duration: 245, start: 0, status: "error" },
      { id: "s2", name: "ValidateSession", service: "auth-api", duration: 12, start: 5, status: "ok" },
      { id: "s3", name: "GetCartItems", service: "cart-service", duration: 34, start: 20, status: "ok" },
      { id: "s4", name: "ProcessPayment", service: "payment-gateway", duration: 180, start: 60, status: "error" },
      { id: "s5", name: "StripeAPI.charge", service: "payment-gateway", duration: 150, start: 70, status: "error" },
    ],
  },
  {
    id: "trace-002",
    name: "GET /api/users/:id",
    service: "user-service",
    duration: 45,
    status: "ok",
    timestamp: "2026-04-12T14:22:58Z",
    spans: [
      { id: "s1", name: "HTTP GET /api/users/:id", service: "api-gateway", duration: 45, start: 0, status: "ok" },
      { id: "s2", name: "ValidateSession", service: "auth-api", duration: 8, start: 2, status: "ok" },
      { id: "s3", name: "PostgreSQL.query", service: "user-service", duration: 25, start: 12, status: "ok" },
    ],
  },
  {
    id: "trace-003",
    name: "POST /api/notifications/send",
    service: "notification-service",
    duration: 89,
    status: "ok",
    timestamp: "2026-04-12T14:22:45Z",
    spans: [
      { id: "s1", name: "HTTP POST /api/notifications/send", service: "api-gateway", duration: 89, start: 0, status: "ok" },
      { id: "s2", name: "ValidatePayload", service: "notification-service", duration: 5, start: 3, status: "ok" },
      { id: "s3", name: "Redis.lpush", service: "notification-service", duration: 8, start: 10, status: "ok" },
      { id: "s4", name: "SendEmail", service: "email-worker", duration: 65, start: 20, status: "ok" },
    ],
  },
  {
    id: "trace-004",
    name: "GET /api/analytics/dashboard",
    service: "analytics-engine",
    duration: 312,
    status: "ok",
    timestamp: "2026-04-12T14:22:30Z",
    spans: [
      { id: "s1", name: "HTTP GET /api/analytics/dashboard", service: "api-gateway", duration: 312, start: 0, status: "ok" },
      { id: "s2", name: "ValidateSession", service: "auth-api", duration: 10, start: 2, status: "ok" },
      { id: "s3", name: "ClickHouse.query", service: "analytics-engine", duration: 180, start: 15, status: "ok" },
      { id: "s4", name: "AggregateResults", service: "analytics-engine", duration: 95, start: 200, status: "ok" },
    ],
  },
  {
    id: "trace-005",
    name: "PUT /api/cart/update",
    service: "cart-service",
    duration: 67,
    status: "ok",
    timestamp: "2026-04-12T14:22:10Z",
    spans: [
      { id: "s1", name: "HTTP PUT /api/cart/update", service: "api-gateway", duration: 67, start: 0, status: "ok" },
      { id: "s2", name: "ValidateSession", service: "auth-api", duration: 9, start: 2, status: "ok" },
      { id: "s3", name: "Redis.get", service: "cache-layer", duration: 4, start: 14, status: "ok" },
      { id: "s4", name: "PostgreSQL.update", service: "cart-service", duration: 35, start: 20, status: "ok" },
    ],
  },
  {
    id: "trace-006",
    name: "POST /api/auth/login",
    service: "auth-api",
    duration: 189,
    status: "error",
    timestamp: "2026-04-12T14:21:55Z",
    spans: [
      { id: "s1", name: "HTTP POST /api/auth/login", service: "api-gateway", duration: 189, start: 0, status: "error" },
      { id: "s2", name: "RateLimit.check", service: "auth-api", duration: 3, start: 2, status: "ok" },
      { id: "s3", name: "LDAP.authenticate", service: "auth-api", duration: 160, start: 8, status: "error" },
    ],
  },
]

// ─── Alerts ──────────────────────────────────────────────────────────────────
export type AlertSeverity = "critical" | "warning" | "info"
export type AlertStatus = "firing" | "resolved" | "pending"

export interface AlertRule {
  id: string
  name: string
  description: string
  severity: AlertSeverity
  status: AlertStatus
  service: string
  condition: string
  lastTriggered: string | null
  enabled: boolean
  notificationChannels: string[]
}

export const SAMPLE_ALERTS: AlertRule[] = [
  {
    id: "alert-001",
    name: "High Error Rate",
    description: "Error rate exceeds 5% for more than 5 minutes",
    severity: "critical",
    status: "firing",
    service: "payment-gateway",
    condition: "error_rate > 5%",
    lastTriggered: "2026-04-12T14:15:00Z",
    enabled: true,
    notificationChannels: ["Slack", "PagerDuty"],
  },
  {
    id: "alert-002",
    name: "High Latency",
    description: "P95 latency exceeds 500ms for more than 3 minutes",
    severity: "warning",
    status: "resolved",
    service: "api-gateway",
    condition: "p95_latency > 500ms",
    lastTriggered: "2026-04-12T13:45:00Z",
    enabled: true,
    notificationChannels: ["Slack"],
  },
  {
    id: "alert-003",
    name: "CPU Utilization",
    description: "CPU usage exceeds 80% for more than 10 minutes",
    severity: "warning",
    status: "pending",
    service: "analytics-engine",
    condition: "cpu_usage > 80%",
    lastTriggered: null,
    enabled: true,
    notificationChannels: ["Email", "Slack"],
  },
  {
    id: "alert-004",
    name: "Memory Warning",
    description: "Memory usage exceeds 90%",
    severity: "critical",
    status: "firing",
    service: "user-service",
    condition: "memory_usage > 90%",
    lastTriggered: "2026-04-12T14:20:00Z",
    enabled: true,
    notificationChannels: ["PagerDuty", "Slack", "Email"],
  },
  {
    id: "alert-005",
    name: "Database Connections",
    description: "Connection pool utilization exceeds 85%",
    severity: "info",
    status: "resolved",
    service: "postgres-primary",
    condition: "conn_pool > 85%",
    lastTriggered: "2026-04-11T22:30:00Z",
    enabled: false,
    notificationChannels: ["Slack"],
  },
  {
    id: "alert-006",
    name: "Disk Space Low",
    description: "Available disk space below 15% on data volume",
    severity: "warning",
    status: "firing",
    service: "data-sync",
    condition: "disk_free < 15%",
    lastTriggered: "2026-04-12T14:05:00Z",
    enabled: true,
    notificationChannels: ["Slack", "Email"],
  },
]

// ─── Patterns ────────────────────────────────────────────────────────────────
export interface LogPattern {
  id: string
  pattern: string
  level: LogLevel
  count: number
  trend: "up" | "down" | "stable"
  trendPercent: number
  services: string[]
  firstSeen: string
  lastSeen: string
  sampleMessage: string
}

export const SAMPLE_PATTERNS: LogPattern[] = [
  {
    id: "p1",
    pattern: "Failed to validate JWT: *",
    level: "error",
    count: 1247,
    trend: "up",
    trendPercent: 23,
    services: ["auth-api"],
    firstSeen: "2 days ago",
    lastSeen: "2 min ago",
    sampleMessage: "Failed to validate JWT: signature_invalid",
  },
  {
    id: "p2",
    pattern: "Slow query detected on * latency > * threshold",
    level: "warn",
    count: 892,
    trend: "stable",
    trendPercent: 2,
    services: ["auth-api", "user-service"],
    firstSeen: "5 days ago",
    lastSeen: "5 min ago",
    sampleMessage: "Slow query detected on POST /v1/authenticate: 452ms latency > 200ms threshold",
  },
  {
    id: "p3",
    pattern: "Transaction failed: *",
    level: "error",
    count: 234,
    trend: "down",
    trendPercent: -18,
    services: ["payment-svc"],
    firstSeen: "1 week ago",
    lastSeen: "15 min ago",
    sampleMessage: "Transaction failed: insufficient funds for account ACC_9821",
  },
  {
    id: "p4",
    pattern: "Cache miss rate exceeded threshold: *",
    level: "warn",
    count: 156,
    trend: "up",
    trendPercent: 45,
    services: ["cache-layer"],
    firstSeen: "3 days ago",
    lastSeen: "1 hour ago",
    sampleMessage: "Cache miss rate exceeded threshold: 15.2% > 10%",
  },
  {
    id: "p5",
    pattern: "Synchronization process completed for partition #*",
    level: "info",
    count: 4521,
    trend: "stable",
    trendPercent: 1,
    services: ["data-sync"],
    firstSeen: "1 month ago",
    lastSeen: "1 min ago",
    sampleMessage: "Synchronization process completed for partition #402. Rows processed: 1,402",
  },
  {
    id: "p6",
    pattern: "Connection established to cluster_node_*",
    level: "info",
    count: 12044,
    trend: "stable",
    trendPercent: 0,
    services: ["ingress-gateway", "data-sync"],
    firstSeen: "2 months ago",
    lastSeen: "30 sec ago",
    sampleMessage: "Connection established to cluster_node_2",
  },
]
