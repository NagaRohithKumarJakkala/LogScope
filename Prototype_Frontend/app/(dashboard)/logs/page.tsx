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
import { Button } from "@/components/ui/button"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { toast } from "sonner"

const LOG_REFRESH_INTERVAL_MS = 5000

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
  const [pageSize, setPageSize] = useState(50)
  const [currentPage, setCurrentPage] = useState(0)
  const { tenantId } = useTenant()
  const isFetchingRef = useRef(false)

  const offset = currentPage * pageSize

  // loadData deps: filters, timeRange, tenantId, currentPage, pageSize, offset
  const loadData = useCallback(async (showLoading = true) => {
    if (isFetchingRef.current) return
    isFetchingRef.current = true
    if (showLoading) setIsLoading(true)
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
          limit: String(pageSize),
          offset: String(offset),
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
      setDataSource(null)
    } finally {
      if (showLoading) setIsLoading(false)
      isFetchingRef.current = false
    }
  }, [filters, timeRange, tenantId, currentPage, pageSize, offset])

  // Reset to page 0 when filters or time range change
  useEffect(() => {
    setCurrentPage(0)
    setSelectedBarLabel(null)
  }, [filters, timeRange])

  // Load data when page or filters change
  useEffect(() => {
    loadData()
  }, [loadData])

  // Auto-refresh logs in the background so newly ingested records appear without a manual reload.
  useEffect(() => {
    const interval = setInterval(() => loadData(false), LOG_REFRESH_INTERVAL_MS)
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

  const totalPages = Math.ceil(totalCount / pageSize)
  const canPrev = currentPage > 0
  const canNext = currentPage < totalPages - 1

  const handlePrevPage = () => {
    if (canPrev) setCurrentPage((p) => p - 1)
  }

  const handleNextPage = () => {
    if (canNext) setCurrentPage((p) => p + 1)
  }

  const handlePageSizeChange = (size: number) => {
    setPageSize(size)
    setCurrentPage(0)
  }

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
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <span className="text-xs text-muted-foreground">Showing <span className="text-foreground font-semibold">{displayLogs.length}</span> {totalCount > 0 && !selectedBarLabel && <>of {totalCount.toLocaleString()}</> } logs</span>
                  <DataSourceBadge source={dataSource} />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Per page:</span>
                  <select value={pageSize} onChange={(e) => handlePageSizeChange(Number(e.target.value))} className="px-2 py-1 text-xs bg-surface-container border border-border/20 rounded text-foreground">
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                    <option value={250}>250</option>
                  </select>
                </div>
              </div>
              <LogTable logs={displayLogs} />
              {totalPages > 1 && <div className="flex items-center justify-between mt-4"><span className="text-xs text-muted-foreground">Page {currentPage + 1} of {totalPages}</span><div className="flex items-center gap-2"><Button variant="outline" size="sm" onClick={handlePrevPage} disabled={!canPrev} className="gap-1.5 text-xs h-8"><ChevronLeft className="w-3.5 h-3.5" /> Previous</Button><Button variant="outline" size="sm" onClick={handleNextPage} disabled={!canNext} className="gap-1.5 text-xs h-8">Next <ChevronRight className="w-3.5 h-3.5" /></Button></div></div>}
            </>
          )}
        </div>
      </div>
    </>
  )
}
