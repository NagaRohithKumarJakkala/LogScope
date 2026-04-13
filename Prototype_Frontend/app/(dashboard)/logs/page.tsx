"use client"

import { useState, useCallback, useEffect, useRef } from "react"
import { TopBar } from "@/components/navigation/top-bar"
import { FilterBar } from "@/components/logs/filter-bar"
import { Histogram } from "@/components/logs/histogram"
import { LogTable } from "@/components/logs/log-table"
import { AddFilterDropdown } from "@/components/logs/add-filter-dropdown"
import type { LogEntry } from "@/components/logs/log-row"
import { fetchLogs, fetchLogsHistogram, type HistogramData } from "@/lib/api/client"
import { DataSourceBadge } from "@/components/data-source-badge"
import { useTenant } from "@/lib/tenant-context"
import { toast } from "sonner"

export default function LogsPage() {
  const [query, setQuery] = useState("")
  // queryRef lets loadData read the current query without it being a dep
  const queryRef = useRef("")
  const [filters, setFilters] = useState<{ id: string; label: string; value: string }[]>([])
  const [allLogs, setAllLogs] = useState<LogEntry[]>([])
  const [availableServices, setAvailableServices] = useState<string[]>([])
  const [histogramData, setHistogramData] = useState<HistogramData["bars"]>([])
  const [timeLabels, setTimeLabels] = useState<string[]>([])
  const [peakLabel, setPeakLabel] = useState("")
  const [isLoading, setIsLoading] = useState(true)
  const [timeRange, setTimeRange] = useState("6h")
  const [dataSource, setDataSource] = useState<"live" | "mock" | null>(null)
  const [totalCount, setTotalCount] = useState(0)
  const [selectedBarLabel, setSelectedBarLabel] = useState<string | null>(null)
  const { tenantId } = useTenant()

  // loadData deps: filters, timeRange, tenantId — NOT query (handled via ref)
  const loadData = useCallback(async () => {
    setIsLoading(true)
    try {
      const serviceFilter = filters.find((f) => f.label === "Service")?.value || ""
      const levelFilter = filters.find((f) => f.label === "Level")?.value || ""
      const currentQuery = queryRef.current

      const [logsResult, histResult] = await Promise.all([
        fetchLogs({
          query: currentQuery,
          service: serviceFilter,
          level: levelFilter,
          timeRange,
          limit: "200",
        }),
        fetchLogsHistogram(timeRange),
      ])

      setDataSource(logsResult.source)
      setAllLogs(logsResult.data.logs)
      setTotalCount(logsResult.data.total)
      setHistogramData(histResult.data.bars)
      setTimeLabels(histResult.data.timeLabels)
      setPeakLabel(histResult.data.peakLabel)

      // Derive available service names for the filter picker
      const services = Array.from(
        new Set((logsResult.data.logs as LogEntry[]).map((l) => l.service))
      ).sort()
      setAvailableServices(services)
    } catch {
      setDataSource("mock")
    } finally {
      setIsLoading(false)
    }
  }, [filters, timeRange, tenantId])

  // Clear bar selection when data reloads (time range or filters changed)
  useEffect(() => {
    setSelectedBarLabel(null)
    loadData()
  }, [loadData])

  // Auto-refresh every 30s
  useEffect(() => {
    const interval = setInterval(loadData, 30000)
    return () => clearInterval(interval)
  }, [loadData])

  const handleQueryChange = useCallback((q: string) => {
    setQuery(q)
    queryRef.current = q
  }, [])

  // Run Query: syncs query ref then fetches
  const handleRunQuery = useCallback(() => {
    loadData()
    toast.success("Query executed")
  }, [loadData])

  const handleRemoveFilter = useCallback((id: string) => {
    setFilters((prev) => prev.filter((f) => f.id !== id))
    toast("Filter removed")
  }, [])

  const handleHistogramBarClick = useCallback((label: string) => {
    setSelectedBarLabel(label || null)
  }, [])

  // Logs visible in the table — apply bar selection on top of allLogs
  const displayLogs = selectedBarLabel
    ? allLogs.filter((l) => (l.time || "").startsWith(selectedBarLabel))
    : allLogs

  const addFilter = useCallback((label: string, value: string) => {
    // Replace same-label filter if it already exists
    setFilters((prev) => {
      const without = prev.filter((f) => f.label !== label)
      return [...without, { id: Date.now().toString(), label, value }]
    })
    toast.success(`Filter: ${label} = ${value}`)
  }, [])

  return (
    <>
      <TopBar
        query={query}
        onQueryChange={handleQueryChange}
        onRunQuery={handleRunQuery}
      />

      <div className="flex-1 overflow-y-auto bg-background">
        <FilterBar
          filters={filters}
          onRemoveFilter={handleRemoveFilter}
          onAddFilter={undefined}
          timeRange={timeRange}
          onTimeRangeChange={setTimeRange}
          isLive={true}
        >
          {/* Add Filter dropdown rendered as a child */}
          <AddFilterDropdown
            services={availableServices}
            onAdd={addFilter}
          />
        </FilterBar>

        <div className="px-8 py-6 animate-fade-in">
          {isLoading ? (
            <div className="bg-surface-container-low rounded-xl p-4 border border-border/10">
              <div className="skeleton h-3 w-40 rounded mb-4" />
              <div className="h-24 flex items-end gap-1 px-2">
                {Array.from({ length: 24 }).map((_, i) => (
                  <div key={i} className="flex-1 skeleton rounded-t-sm" style={{ height: `${20 + Math.random() * 60}%` }} />
                ))}
              </div>
            </div>
          ) : (
            <Histogram
              data={histogramData}
              timeLabels={timeLabels}
              peakLabel={peakLabel}
              onBarClick={handleHistogramBarClick}
              selectedBarLabel={selectedBarLabel}
            />
          )}
        </div>

        <div className="px-8 pb-12 animate-fade-in-up">
          {isLoading ? (
            <div className="bg-surface-container rounded-xl border border-border/10 p-4 space-y-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="flex gap-4">
                  <div className="skeleton h-4 w-20 rounded" />
                  <div className="skeleton h-4 w-24 rounded" />
                  <div className="skeleton h-4 w-12 rounded" />
                  <div className="skeleton h-4 flex-1 rounded" />
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 mb-3">
                <span className="text-xs text-muted-foreground">
                  Showing{" "}
                  <span className="text-foreground font-semibold">{displayLogs.length}</span>
                  {selectedBarLabel ? (
                    <> logs at {selectedBarLabel} · <button onClick={() => setSelectedBarLabel(null)} className="text-primary hover:text-primary/70">show all</button></>
                  ) : (
                    <>{totalCount > allLogs.length && <> of {totalCount.toLocaleString()}</>} logs</>
                  )}
                </span>
                <DataSourceBadge source={dataSource} />
              </div>
              <LogTable logs={displayLogs} />
            </>
          )}
        </div>
      </div>
    </>
  )
}

