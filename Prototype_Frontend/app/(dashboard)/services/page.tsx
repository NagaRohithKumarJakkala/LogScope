"use client"

import { useEffect, useState } from "react"
import { LogTable } from "@/components/logs/log-table"
import { AlertCircle, Activity, Server, Clock, RefreshCw } from "lucide-react"
import { formatTimestamp } from "@/lib/api/backend" // We can use a client-safe formatter or just raw string
import type { LogEntry } from "@/components/logs/log-row"

interface ServiceData {
  service_name: string
  error_count: number
  total_count: number
  logs: {
    timestamp: string
    trace_id: string
    span_id: string
    severity_text: string
    body: string
  }[]
}

export default function ServicesPage() {
  const [services, setServices] = useState<ServiceData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())

  const fetchData = async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/services")
      if (!res.ok) throw new Error("Failed to fetch services")
      const json = await res.json()
      if (json.error) throw new Error(json.error)
      setServices(json.data)
      setLastUpdated(new Date())
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
    const interval = setInterval(fetchData, 10000) // Poll every 10 seconds
    return () => clearInterval(interval)
  }, [])

  if (loading && services.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        <RefreshCw className="w-5 h-5 mr-3 animate-spin" />
        Loading services...
      </div>
    )
  }

  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/20 text-red-500 p-4 rounded-xl flex items-start">
        <AlertCircle className="w-5 h-5 mr-3 mt-0.5" />
        <div>
          <h3 className="font-bold">Error loading services</h3>
          <p className="text-sm opacity-90">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center">
            <Server className="w-6 h-6 mr-2 text-primary" />
            Service Logs
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Real-time live log tail and metrics for all active services.
          </p>
        </div>
        <div className="flex items-center space-x-4 text-xs text-muted-foreground">
          <span className="flex items-center">
            <Clock className="w-3.5 h-3.5 mr-1.5" />
            Last updated: {lastUpdated.toLocaleTimeString()}
          </span>
          <button 
            onClick={fetchData}
            className="flex items-center hover:text-white transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {services.length === 0 ? (
        <div className="bg-surface-container rounded-xl border border-border/10 p-12 text-center">
          <Server className="w-12 h-12 text-muted-foreground mx-auto mb-4 opacity-50" />
          <h3 className="text-lg font-medium text-white">No services found</h3>
          <p className="text-muted-foreground mt-2">
            Waiting for logs to be ingested from Vector...
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {services.map((svc) => {
            // Map the API response to LogEntry for LogTable
            const mappedLogs: LogEntry[] = svc.logs.map((l, i) => {
              // Ensure we have a valid timestamp display format (fallback if backend.ts format isn't client-safe)
              let timeDisplay = l.timestamp
              if (timeDisplay.includes("T")) {
                const parts = timeDisplay.split("T")
                const timeStr = parts[1].split(".")[0]
                timeDisplay = timeStr
              }
              
              return {
                id: `${svc.service_name}-${i}`,
                timestamp: timeDisplay,
                service: svc.service_name,
                level: (l.severity_text || "INFO").toLowerCase(),
                message: l.body,
                traceId: l.trace_id,
                spanId: l.span_id,
              }
            })

            const hasErrors = svc.error_count > 0

            return (
              <div 
                key={svc.service_name} 
                className="bg-surface-container rounded-xl border border-border/10 overflow-hidden flex flex-col"
              >
                {/* Card Header */}
                <div className="p-4 border-b border-border/10 flex items-center justify-between bg-surface-container-high/30">
                  <div className="flex items-center space-x-3">
                    <div className={`w-2 h-2 rounded-full ${hasErrors ? 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)]' : 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]'}`} />
                    <h2 className="font-semibold text-lg text-white tracking-tight">{svc.service_name}</h2>
                  </div>
                  
                  <div className="flex space-x-4">
                    <div className="flex flex-col items-end">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Errors (1h)</span>
                      <span className={`text-sm font-bold ${hasErrors ? 'text-red-400' : 'text-emerald-400'}`}>
                        {svc.error_count.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex flex-col items-end">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Logs (1h)</span>
                      <span className="text-sm font-bold text-white">
                        {svc.total_count.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Body - Log Table */}
                <div className="flex-1 max-h-[350px] overflow-y-auto custom-scrollbar">
                  {mappedLogs.length > 0 ? (
                    <LogTable logs={mappedLogs} className="border-0 rounded-none bg-transparent" />
                  ) : (
                    <div className="h-full flex items-center justify-center p-8 text-sm text-muted-foreground">
                      No recent logs available for this service.
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
