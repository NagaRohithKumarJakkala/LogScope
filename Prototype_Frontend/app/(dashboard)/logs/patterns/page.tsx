"use client"

import { useState, useMemo, useEffect, useCallback } from "react"
import { TopBar } from "@/components/navigation/top-bar"
import { FilterBar } from "@/components/logs/filter-bar"
import { AddFilterDropdown } from "@/components/logs/add-filter-dropdown"
import { Card, CardContent } from "@/components/ui/card"
import { LevelBadge } from "@/components/logs/level-badge"
import { Button } from "@/components/ui/button"
import { TrendingUp, TrendingDown, Minus, ArrowUpDown, ChevronDown } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SAMPLE_PATTERNS, type LogPattern } from "@/lib/mock-data"
import { fetchPatterns, type PatternData } from "@/lib/api/client"
import { DataSourceBadge } from "@/components/data-source-badge"
import { useTenant } from "@/lib/tenant-context"
import { cn } from "@/lib/utils"
import { toast } from "sonner"

function TrendIcon({ trend }: { trend: LogPattern["trend"] }) {
  if (trend === "up") return <TrendingUp className="w-4 h-4 text-destructive" />
  if (trend === "down") return <TrendingDown className="w-4 h-4 text-secondary" />
  return <Minus className="w-4 h-4 text-muted-foreground" />
}

type SortKey = "count" | "trend" | "lastSeen"

export default function PatternsPage() {
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<{ id: string; label: string; value: string }[]>([])
  const [timeRange, setTimeRange] = useState("24h")
  const [sortBy, setSortBy] = useState<SortKey>("count")
  const [selectedPatternId, setSelectedPatternId] = useState<string | null>(null)
  const [patterns, setPatterns] = useState<LogPattern[]>(SAMPLE_PATTERNS)
  const [dataSource, setDataSource] = useState<"live" | "mock" | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const { tenantId } = useTenant()

  const loadPatterns = useCallback(async () => {
    setIsLoading(true)
    try {
      const result = await fetchPatterns(timeRange)
      setDataSource(result.source)
      const mapped: LogPattern[] = result.data.map((p: PatternData) => ({
        id: p.id,
        pattern: p.pattern,
        level: p.level as any,
        count: p.count,
        trend: p.trend,
        trendPercent: p.trendPercent,
        services: p.services,
        firstSeen: p.firstSeen,
        lastSeen: p.lastSeen,
        sampleMessage: p.sampleMessage,
      }))
      setPatterns(mapped)
    } catch {
      setDataSource("mock")
      setPatterns(SAMPLE_PATTERNS)
    } finally {
      setIsLoading(false)
    }
  }, [tenantId, timeRange])

  useEffect(() => {
    loadPatterns()
  }, [loadPatterns])

  const handleRemoveFilter = useCallback((id: string) => {
    setFilters((prev) => prev.filter((f) => f.id !== id))
  }, [])

  const addFilter = useCallback((label: string, value: string) => {
    setFilters((prev) => {
      const without = prev.filter((f) => f.label !== label)
      return [...without, { id: Date.now().toString(), label, value }]
    })
    toast.success(`Filter: ${label} = ${value}`)
  }, [])

  const levelFilter = filters.find((f) => f.label === "Level")?.value?.toUpperCase() || ""

  const filteredPatterns = useMemo(() => {
    let result = [...patterns]

    if (query) {
      const q = query.toLowerCase()
      result = result.filter(
        (p) => p.pattern.toLowerCase().includes(q) || p.services.some((s) => s.includes(q))
      )
    }

    if (levelFilter) {
      result = result.filter((p) => {
        const pl = p.level.toUpperCase()
        if (levelFilter === "ERROR") return pl === "ERROR" || pl === "CRITICAL"
        if (levelFilter === "WARN") return pl === "WARN" || pl === "WARNING"
        return pl === levelFilter
      })
    }

    result.sort((a, b) => {
      if (sortBy === "count") return b.count - a.count
      if (sortBy === "trend") return Math.abs(b.trendPercent) - Math.abs(a.trendPercent)
      return 0
    })

    return result
  }, [query, sortBy, patterns, levelFilter])

  return (
    <>
      <TopBar
        query={query}
        onQueryChange={setQuery}
        onRunQuery={() => loadPatterns()}
      />

      <div className="flex-1 overflow-y-auto bg-background">
        <FilterBar
          filters={filters}
          onRemoveFilter={handleRemoveFilter}
          timeRange={timeRange}
          onTimeRangeChange={setTimeRange}
          isLive={false}
        >
          <AddFilterDropdown
            onAdd={addFilter}
            showServices={false}
          />
        </FilterBar>

        <div className="px-8 py-6">
          <div className="flex items-center justify-between mb-6 animate-fade-in">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-2xl font-bold text-foreground tracking-tight">Log Patterns</h2>
                <DataSourceBadge source={dataSource} />
              </div>
              <p className="text-muted-foreground mt-1 text-sm">
                {isLoading ? (
                  <span className="skeleton h-4 w-40 rounded inline-block" />
                ) : (
                  <>
                    <span className="text-foreground font-semibold">{filteredPatterns.length}</span> recurring patterns detected
                  </>
                )}
              </p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2 bg-surface-container border-border/20 text-xs">
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  Sort: {sortBy === "count" ? "Frequency" : sortBy === "trend" ? "Trending" : "Recent"}
                  <ChevronDown className="w-3.5 h-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="bg-surface-container-high border-border/20">
                <DropdownMenuItem onClick={() => setSortBy("count")}>Frequency</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setSortBy("trend")}>Trending</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setSortBy("lastSeen")}>Recent</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {isLoading ? (
            <div className="grid gap-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="bg-surface-container rounded-xl border border-border/10 p-5 animate-pulse">
                  <div className="flex justify-between items-start mb-3">
                    <div className="space-y-2 flex-1">
                      <div className="skeleton h-4 w-3/4 rounded" />
                      <div className="skeleton h-5 w-16 rounded-full" />
                    </div>
                    <div className="skeleton h-8 w-16 rounded" />
                  </div>
                  <div className="skeleton h-3 w-full rounded mt-3" />
                </div>
              ))}
            </div>
          ) : filteredPatterns.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-muted-foreground/50">
              <p className="text-sm">No patterns found for this selection.</p>
              <p className="text-xs mt-1">Try adjusting the time range or removing filters.</p>
            </div>
          ) : (
            <div className="grid gap-3">
              {filteredPatterns.map((pattern, i) => (
                <Card
                  key={pattern.id}
                  onClick={() => setSelectedPatternId(selectedPatternId === pattern.id ? null : pattern.id)}
                  className={cn(
                    "bg-surface-container border-border/10 cursor-pointer card-glow animate-fade-in-up",
                    selectedPatternId === pattern.id && "border-primary/30 bg-surface-container-high/50"
                  )}
                  style={{ animationDelay: `${i * 0.05}s` }}
                >
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between gap-4 mb-3">
                      <div className="flex-1 min-w-0">
                        <p className="font-mono text-sm text-foreground mb-2 truncate">{pattern.pattern}</p>
                        <div className="flex items-center gap-2">
                          <LevelBadge level={pattern.level} />
                          {pattern.trend === "up" && (
                            <span className="text-[10px] text-destructive font-semibold">+{pattern.trendPercent}% â†‘</span>
                          )}
                          {pattern.trend === "down" && (
                            <span className="text-[10px] text-secondary font-semibold">{pattern.trendPercent}% â†“</span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <TrendIcon trend={pattern.trend} />
                        <span className="text-2xl font-bold text-foreground tabular-nums">
                          {pattern.count.toLocaleString()}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>Services: {pattern.services.join(", ")}</span>
                      <span className="w-px h-3 bg-border/20" />
                      <span>First: {pattern.firstSeen}</span>
                      <span className="w-px h-3 bg-border/20" />
                      <span>Last: {pattern.lastSeen}</span>
                    </div>

                    {selectedPatternId === pattern.id && (
                      <div className="mt-4 pt-4 border-t border-border/10 animate-fade-in">
                        <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2">Sample Message</p>
                        <pre className="font-mono text-xs text-muted-foreground/80 bg-surface-container-lowest rounded-lg p-3 overflow-x-auto whitespace-pre-wrap">
                          {pattern.sampleMessage}
                        </pre>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

