"use client"

import { useState, useEffect, useMemo, useCallback } from "react"
import {
  GitBranch,
  Search,
  Clock,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  CheckCircle2,
  Filter,
  RefreshCcw,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { SAMPLE_TRACES, type Span, type Trace } from "@/lib/mock-data"
import { fetchTraces, type TraceData } from "@/lib/api/client"
import { DataSourceBadge } from "@/components/data-source-badge"
import { useTenant } from "@/lib/tenant-context"
import { toast } from "sonner"

function SpanBar({ span, totalDuration }: { span: Span; totalDuration: number }) {
  const left = (span.start / totalDuration) * 100
  const width = (span.duration / totalDuration) * 100

  return (
    <div className="relative h-6 w-full">
      <div
        className={cn(
          "absolute h-5 rounded-sm transition-all duration-300",
          span.status === "error" ? "bg-destructive/70" : "bg-primary/70"
        )}
        style={{ left: `${left}%`, width: `${Math.max(width, 2)}%` }}
      />
    </div>
  )
}

function TraceRow({ trace, isExpanded, onToggle }: { trace: Trace; isExpanded: boolean; onToggle: () => void }) {
  return (
    <div className="border-b border-border/10">
      <button
        onClick={onToggle}
        className="w-full px-4 py-3 flex items-center gap-4 hover:bg-surface-container-high/30 transition-colors text-left"
      >
        <span className="text-muted-foreground">
          {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </span>
        <span className="flex-shrink-0">
          {trace.status === "error" ? (
            <AlertCircle className="w-4 h-4 text-destructive" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-secondary" />
          )}
        </span>
        <span className="font-mono text-sm text-foreground min-w-[200px]">{trace.name}</span>
        <span className="text-xs text-muted-foreground px-2 py-0.5 rounded bg-surface-container-highest">
          {trace.service}
        </span>
        <span className={cn(
          "font-mono text-sm ml-auto tabular-nums",
          trace.duration > 200 ? "text-destructive" : trace.duration > 100 ? "text-warning" : "text-muted-foreground"
        )}>
          {trace.duration}ms
        </span>
        <span className="text-xs text-muted-foreground">
          {new Date(trace.timestamp).toLocaleTimeString()}
        </span>
      </button>

      {isExpanded && (
        <div className="px-4 pb-4 bg-surface-container-low/50 animate-fade-in">
          {/* Timeline Header */}
          <div className="flex items-center gap-2 py-2 border-b border-border/10">
            <div className="w-[300px] text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              Span
            </div>
            <div className="flex-1 flex items-center justify-between text-[10px] text-muted-foreground">
              <span>0ms</span>
              <span>{Math.round(trace.duration / 4)}ms</span>
              <span>{Math.round(trace.duration / 2)}ms</span>
              <span>{Math.round(trace.duration * 0.75)}ms</span>
              <span>{trace.duration}ms</span>
            </div>
          </div>

          {/* Spans */}
          {trace.spans.map((span, i) => (
            <div
              key={span.id}
              className="flex items-center gap-2 py-2 hover:bg-surface-container/50 animate-fade-in-up"
              style={{ animationDelay: `${i * 0.04}s` }}
            >
              <div className="w-[300px] flex flex-col">
                <span className="font-mono text-xs text-foreground truncate">{span.name}</span>
                <span className="text-[10px] text-muted-foreground">{span.service}</span>
              </div>
              <div className="flex-1 relative">
                <div className="absolute inset-0 flex">
                  {[0, 1, 2, 3].map((j) => (
                    <div key={j} className="flex-1 border-l border-border/10" />
                  ))}
                </div>
                <SpanBar span={span} totalDuration={trace.duration} />
              </div>
              <span className="font-mono text-xs text-muted-foreground w-16 text-right tabular-nums">
                {span.duration}ms
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function TracesPage() {
  const [expandedTrace, setExpandedTrace] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [timeRange, setTimeRange] = useState("1h")
  const [statusFilter, setStatusFilter] = useState<"all" | "ok" | "error">("all")
  const [isLoading, setIsLoading] = useState(true)
  const [traces, setTraces] = useState<Trace[]>(SAMPLE_TRACES)
  const [dataSource, setDataSource] = useState<"live" | "mock" | null>(null)
  const { tenantId } = useTenant()

  const loadData = useCallback(async () => {
    try {
      const result = await fetchTraces({ timeRange, status: statusFilter, search: searchQuery })
      setDataSource(result.source)
      const mapped: Trace[] = result.data.map((t: TraceData) => ({
        id: t.id,
        name: t.name,
        service: t.service,
        duration: t.duration,
        status: t.status,
        timestamp: t.timestamp,
        spans: t.spans.map((s) => ({
          id: s.id,
          name: s.name,
          service: s.service,
          duration: s.duration,
          start: s.start,
          status: s.status,
        })),
      }))
      setTraces(mapped)
      if (mapped.length > 0 && !expandedTrace) {
        setExpandedTrace(mapped[0].id)
      }
    } catch {
      setDataSource("mock")
      setTraces(SAMPLE_TRACES)
      if (!expandedTrace) setExpandedTrace("trace-001")
    }
  }, [timeRange, statusFilter, searchQuery, tenantId])

  useEffect(() => {
    setIsLoading(true)
    loadData().finally(() => setIsLoading(false))
  }, [loadData])

  // Auto-refresh every 30s
  useEffect(() => {
    const id = setInterval(() => { loadData() }, 30_000)
    return () => clearInterval(id)
  }, [loadData])

  const filteredTraces = useMemo(() => {
    return traces.filter((trace) => {
      const matchSearch =
        !searchQuery ||
        trace.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        trace.service.toLowerCase().includes(searchQuery.toLowerCase())
      const matchStatus = statusFilter === "all" || trace.status === statusFilter
      return matchSearch && matchStatus
    })
  }, [searchQuery, statusFilter, traces])

  const stats = useMemo(() => ({
    total: traces.length,
    avgDuration: traces.length > 0 ? Math.round(traces.reduce((a, t) => a + t.duration, 0) / traces.length) : 0,
    errorRate: traces.length > 0 ? ((traces.filter((t) => t.status === "error").length / traces.length) * 100).toFixed(1) : "0.0",
    p99: traces.length > 0 ? Math.max(...traces.map((t) => t.duration)) : 0,
  }), [traces])

  return (
    <div className="flex flex-col gap-6 p-8 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-foreground tracking-tight">Traces</h1>
            <DataSourceBadge source={dataSource} />
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Distributed tracing across your services
          </p>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { icon: GitBranch, color: "primary", value: `${stats.total * 2}K+`, label: "Total Traces" },
          { icon: Clock, color: "secondary", value: `${stats.avgDuration}ms`, label: "Avg Duration" },
          { icon: AlertCircle, color: "destructive", value: `${stats.errorRate}%`, label: "Error Rate" },
          { icon: Clock, color: "warning", value: `${stats.p99}ms`, label: "P99 Latency" },
        ].map((stat, i) => (
          <Card key={stat.label} className="bg-surface-container border-border/10 animate-fade-in-up" style={{ animationDelay: `${i * 0.08}s` }}>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className={`p-2 rounded-lg bg-${stat.color}/10`}>
                  <stat.icon className={`w-4 h-4 text-${stat.color}`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground tabular-nums">{stat.value}</p>
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Search and Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search traces by name or service..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 bg-surface-container border-border/20 placeholder:text-muted-foreground/50"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="gap-2 bg-surface-container border-border/20">
              <Clock className="w-4 h-4" />
              Last {timeRange}
              <ChevronDown className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="bg-surface-container-high border-border/20">
            <DropdownMenuItem onClick={() => setTimeRange("15m")}>Last 15m</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setTimeRange("1h")}>Last 1h</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setTimeRange("6h")}>Last 6h</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setTimeRange("24h")}>Last 24h</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="gap-2 bg-surface-container border-border/20">
              <Filter className="w-4 h-4" />
              {statusFilter === "all" ? "All Status" : statusFilter === "ok" ? "OK Only" : "Errors Only"}
              <ChevronDown className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="bg-surface-container-high border-border/20">
            <DropdownMenuItem onClick={() => { setStatusFilter("all"); toast.info("Showing all traces") }}>All</DropdownMenuItem>
            <DropdownMenuItem onClick={() => { setStatusFilter("ok"); toast.info("Showing successful traces") }}>OK Only</DropdownMenuItem>
            <DropdownMenuItem onClick={() => { setStatusFilter("error"); toast.info("Showing error traces") }}>Errors Only</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Traces List */}
      <Card className="bg-surface-container border-border/10 overflow-hidden">
        <CardHeader className="border-b border-border/10 py-3">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Recent Traces ({filteredTraces.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4">
                  <div className="skeleton h-4 w-4 rounded" />
                  <div className="skeleton h-4 w-48 rounded" />
                  <div className="skeleton h-4 w-24 rounded ml-auto" />
                </div>
              ))}
            </div>
          ) : filteredTraces.length > 0 ? (
            filteredTraces.map((trace) => (
              <TraceRow
                key={trace.id}
                trace={trace}
                isExpanded={expandedTrace === trace.id}
                onToggle={() => setExpandedTrace(expandedTrace === trace.id ? null : trace.id)}
              />
            ))
          ) : (
            <div className="p-12 text-center">
              <GitBranch className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No traces matching your filters</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
