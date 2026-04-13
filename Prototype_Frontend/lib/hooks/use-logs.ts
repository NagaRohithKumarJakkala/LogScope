"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import type { LogEntry } from "@/components/logs/log-row"
import type { LogLevel } from "@/components/logs/level-badge"

// Simulated log generation for demo purposes
const services = [
  "auth-api",
  "data-sync",
  "metrics-worker",
  "ingress-gateway",
  "payment-svc",
  "user-service",
  "notification-hub",
  "cache-layer",
]

const levels: LogLevel[] = ["info", "warn", "error", "debug"]

const messageTemplates: Record<LogLevel, string[]> = {
  info: [
    "Request processed successfully",
    "Connection established to cluster_node_",
    "Cache refreshed for key: ",
    "Batch job completed: ",
    "User session created: ",
  ],
  warn: [
    "Slow query detected: latency exceeded threshold",
    "Deprecation warning: legacy API endpoint",
    "High memory usage detected: ",
    "Rate limit approaching: ",
    "Cache miss rate elevated: ",
  ],
  error: [
    "Failed to validate JWT: signature_invalid",
    "Database connection timeout",
    "Transaction failed: insufficient funds",
    "Service unavailable: upstream error",
    "Authentication failed: invalid credentials",
  ],
  debug: [
    "Processing request payload",
    "Executing database query",
    "Cache lookup initiated",
    "Validating input parameters",
    "Serializing response data",
  ],
}

function generateRandomLog(): LogEntry {
  const level = levels[Math.floor(Math.random() * levels.length)]
  const service = services[Math.floor(Math.random() * services.length)]
  const messages = messageTemplates[level]
  const message = messages[Math.floor(Math.random() * messages.length)]
  const now = new Date()
  const timestamp = `${now.getHours().toString().padStart(2, "0")}:${now
    .getMinutes()
    .toString()
    .padStart(2, "0")}:${now.getSeconds().toString().padStart(2, "0")}.${now
    .getMilliseconds()
    .toString()
    .padStart(3, "0")}`

  return {
    id: `log_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    timestamp,
    service,
    level,
    message: message + (Math.random() > 0.5 ? ` (ref: ${Math.random().toString(36).substr(2, 8)})` : ""),
    metadata: {
      request_id: `req_${Math.random().toString(36).substr(2, 8)}`,
      duration_ms: Math.floor(Math.random() * 500),
    },
  }
}

interface UseLogsOptions {
  isLive?: boolean
  intervalMs?: number
  maxLogs?: number
}

export function useLogs(
  initialLogs: LogEntry[] = [],
  options: UseLogsOptions = {}
) {
  const { isLive = true, intervalMs = 2000, maxLogs = 100 } = options
  const [logs, setLogs] = useState<LogEntry[]>(initialLogs)
  const [isPaused, setIsPaused] = useState(!isLive)
  const intervalRef = useRef<NodeJS.Timeout | null>(null)

  const addLog = useCallback(
    (log: LogEntry) => {
      setLogs((prev) => {
        const newLogs = [log, ...prev]
        return newLogs.slice(0, maxLogs)
      })
    },
    [maxLogs]
  )

  const clearLogs = useCallback(() => {
    setLogs([])
  }, [])

  const togglePause = useCallback(() => {
    setIsPaused((prev) => !prev)
  }, [])

  // Simulate real-time log streaming
  useEffect(() => {
    if (isPaused) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
      return
    }

    intervalRef.current = setInterval(() => {
      const newLog = generateRandomLog()
      addLog(newLog)
    }, intervalMs)

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
      }
    }
  }, [isPaused, intervalMs, addLog])

  return {
    logs,
    addLog,
    clearLogs,
    isPaused,
    togglePause,
    setLogs,
  }
}
