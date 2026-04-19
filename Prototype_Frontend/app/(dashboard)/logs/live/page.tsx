"use client"

import { useState, useEffect, useCallback, useRef, useMemo } from "react"
import { Play, Pause, Trash2, Wifi, WifiOff } from "lucide-react"
import { TopBar } from "@/components/navigation/top-bar"
import { FilterBar } from "@/components/logs/filter-bar"
import { AddFilterDropdown } from "@/components/logs/add-filter-dropdown"
import { LogTable } from "@/components/logs/log-table"
import { Button } from "@/components/ui/button"
import { DataSourceBadge } from "@/components/data-source-badge"
import { fetchLiveLogs } from "@/lib/api/client"
import { useTenant } from "@/lib/tenant-context"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import type { LogEntry } from "@/components/logs/log-row"

const MAX_LOGS = 200
const POLL_INTERVAL_MS = 2000

export default function LiveTailPage() {
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<{ id: string; label: string; value: string }[]>([])
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [isPaused, setIsPaused] = useState(false)
  const [dataSource, setDataSource] = useState<"live" | "mock" | null>(null)
  const [availableServices, setAvailableServices] = useState<string[]>([])
  const [lastRefreshAt, setLastRefreshAt] = useState<Date | null>(null)
  const intervalRef = useRef<NodeJS.Timeout | null>(null)
  const seenIdsRef = useRef(new Set<string>())
  const cursorRef = useRef<string | undefined>(undefined)
  const { tenantId } = useTenant()

  const levelFilter = filters.find((f) => f.label === "Level")?.value || ""
  const serviceFilter = filters.find((f) => f.label === "Service")?.value || ""

  const pollLogs = useCallback(async () => {
    try {
      const result = await fetchLiveLogs({
        since: cursorRef.current,
        level: levelFilter || undefined,
        service: serviceFilter || undefined,
      })
      setDataSource(result.source)
      if (result.data.cursor) {
        cursorRef.current = result.data.cursor
      }
      const newLogs = result.data.logs.filter((l: LogEntry) => !seenIdsRef.current.has(l.id))
      if (newLogs.length > 0) {
        for (const log of newLogs) seenIdsRef.current.add(log.id)
        setLogs((prev) => [...newLogs, ...prev].slice(0, MAX_LOGS))
        // Collect new services dynamically
        setAvailableServices((prev) => {
          const set = new Set(prev)
          for (const log of newLogs) if (log.service) set.add(log.service)
          return Array.from(set).sort()
        })
      }
      setLastRefreshAt(new Date())
    } catch {
      setDataSource(null)
    }
  }, [tenantId, levelFilter, serviceFilter])

  // Clear log buffer when filters change so old results don't persist
  useEffect(() => {
    seenIdsRef.current.clear()
    cursorRef.current = undefined
    setLogs([])
  }, [pollLogs])

  useEffect(() => {
    if (isPaused) {
      if (intervalRef.current) clearInterval(intervalRef.current)
      intervalRef.current = null
      return
    }
    pollLogs()
    intervalRef.current = setInterval(pollLogs, POLL_INTERVAL_MS)
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [isPaused, pollLogs])

  const handleRemoveFilter = useCallback((id: string) => {
    const removed = filters.find((f) => f.id === id)
    setFilters((prev) => prev.filter((f) => f.id !== id))
    if (removed) toast.info(`Removed filter: ${removed.label}`)
  }, [filters])

  const addFilter = useCallback((label: string, value: string) => {
    setFilters((prev) => {
      const without = prev.filter((f) => f.label !== label)
      return [...without, { id: Date.now().toString(), label, value }]
    })
    toast.success(`Filter: ${label} = ${value}`)
  }, [])

  const handleTogglePause = () => {
    setIsPaused((p) => !p)
    toast(isPaused ? "Stream resumed" : "Stream paused", {
      icon: isPaused ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />,
    })
  }

  const handleClear = () => {
    setLogs([])
    seenIdsRef.current.clear()
    toast.info("Log buffer cleared")
  }

  const displayLogs = useMemo(() => {
    if (!query) return logs
    const q = query.toLowerCase()
    return logs.filter(
      (l) =>
        l.message?.toLowerCase().includes(q) ||
        l.service?.toLowerCase().includes(q) ||
        l.level?.toLowerCase().includes(q)
    )
  }, [logs, query])

  return (
    <>
      <TopBar
        query={query}
        onQueryChange={setQuery}
        onRunQuery={() => {}}
      />

      <div className="flex-1 overflow-y-auto bg-background">
        <FilterBar
          filters={filters}
          onRemoveFilter={handleRemoveFilter}
          timeRange="Real-time"
          isLive={!isPaused}
        >
          <AddFilterDropdown
            services={availableServices}
            showServices={availableServices.length > 0}
            onAdd={addFilter}
          />
        </FilterBar>

        {/* Live Controls */}
        <div className="px-8 py-4 flex items-center justify-between border-b border-border/5 animate-fade-in">
          <div className="flex items-center gap-4">
            <Button
              variant={isPaused ? "default" : "outline"}
              size="sm"
              onClick={handleTogglePause}
              className="flex items-center gap-2"
            >
              {isPaused ? (
                <>
                  <Play className="w-4 h-4" />
                  Resume
                </>
              ) : (
                <>
                  <Pause className="w-4 h-4" />
                  Pause
                </>
              )}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClear}
              className="flex items-center gap-2 text-muted-foreground"
            >
              <Trash2 className="w-4 h-4" />
              Clear
            </Button>

            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "w-2 h-2 rounded-full",
                  isPaused ? "bg-muted-foreground" : "bg-secondary animate-pulse"
                )}
              />
              <span className="text-xs font-medium text-muted-foreground">
                {isPaused ? "Paused" : "Live — polling every 2s"}
              </span>
            </div>
          </div>
          <div className="text-xs text-muted-foreground font-mono tabular-nums flex items-center gap-2">
            <DataSourceBadge source={dataSource} />
            {lastRefreshAt && (
              <span>
                Updated {lastRefreshAt.toLocaleTimeString([], { hour12: false })}
              </span>
            )}
            {displayLogs.length} logs displayed
          </div>
        </div>

        <div className="px-8 py-6 pb-12">
          {displayLogs.length === 0 && !isPaused ? (
            <div className="flex flex-col items-center justify-center py-20 text-muted-foreground/50 gap-3">
              <div className="w-6 h-6 rounded-full border-2 border-current border-t-transparent animate-spin" />
              <p className="text-sm">Waiting for logs…</p>
              {(levelFilter || serviceFilter) && (
                <p className="text-xs mt-1">Streaming with active filters</p>
              )}
            </div>
          ) : (
            <LogTable logs={displayLogs} />
          )}
        </div>
      </div>
    </>
  )
}

