"use client"

import { useState, useEffect, useCallback } from "react"
import {
  Activity,
  TrendingUp,
  TrendingDown,
  Clock,
  Server,
  Cpu,
  HardDrive,
  Wifi,
  ChevronDown,
  RefreshCcw,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
} from "recharts"
import { generateTimeSeries, generateRequestData, generateLatencyData, SERVICES } from "@/lib/mock-data"
import { fetchMetrics, type MetricsData } from "@/lib/api/client"
import { DataSourceBadge } from "@/components/data-source-badge"
import { useTenant } from "@/lib/tenant-context"
import { cn } from "@/lib/utils"
import { toast } from "sonner"

const TOOLTIP_STYLE = {
  contentStyle: {
    backgroundColor: "#1c2028",
    border: "1px solid #45484f",
    borderRadius: "8px",
    fontSize: "12px",
  },
  labelStyle: { color: "#ecedf6" },
}

const AXIS_STYLE = {
  stroke: "#a9abb3",
  fontSize: 10,
  tickLine: false as const,
  axisLine: false as const,
}

interface MetricCardProps {
  title: string
  value: string
  change: number
  icon: React.ElementType
  suffix?: string
  isLoading?: boolean
}

function MetricCard({ title, value, change, icon: Icon, suffix = "", isLoading }: MetricCardProps) {
  const isPositive = change >= 0
  const TrendIcon = isPositive ? TrendingUp : TrendingDown

  if (isLoading) {
    return (
      <Card className="bg-surface-container border-border/10">
        <CardContent className="p-6">
          <div className="flex items-start justify-between">
            <div className="flex flex-col gap-3">
              <div className="skeleton h-3 w-20 rounded" />
              <div className="skeleton h-8 w-16 rounded" />
            </div>
            <div className="skeleton h-11 w-11 rounded-xl" />
          </div>
          <div className="skeleton h-4 w-32 rounded mt-4" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="bg-surface-container border-border/10 card-glow animate-fade-in-up">
      <CardContent className="p-6">
        <div className="flex items-start justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              {title}
            </span>
            <span className="text-3xl font-bold text-foreground tabular-nums">
              {value}
              {suffix && <span className="text-lg text-muted-foreground ml-1">{suffix}</span>}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-primary/10">
            <Icon className="w-5 h-5 text-primary" />
          </div>
        </div>
        <div className="flex items-center gap-1 mt-4">
          <TrendIcon className={`w-4 h-4 ${isPositive ? "text-secondary" : "text-destructive"}`} />
          <span className={`text-sm font-medium ${isPositive ? "text-secondary" : "text-destructive"}`}>
            {isPositive ? "+" : ""}{change}%
          </span>
          <span className="text-sm text-muted-foreground ml-1">vs last period</span>
        </div>
      </CardContent>
    </Card>
  )
}

const FALLBACK_SERVICE_HEALTH = [
  { name: "auth-api", status: "healthy" as const, requests: "12.4K", errorRate: "0.02%", latency: "23ms" },
  { name: "user-service", status: "healthy" as const, requests: "8.2K", errorRate: "0.05%", latency: "45ms" },
  { name: "payment-gateway", status: "degraded" as const, requests: "3.1K", errorRate: "2.1%", latency: "156ms" },
  { name: "notification-service", status: "healthy" as const, requests: "15.8K", errorRate: "0.01%", latency: "12ms" },
  { name: "analytics-engine", status: "healthy" as const, requests: "5.6K", errorRate: "0.08%", latency: "89ms" },
]

export default function MetricsPage() {
  const [timeRange, setTimeRange] = useState("24h")
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [dataSource, setDataSource] = useState<"live" | "mock" | null>(null)
  const [cpuData, setCpuData] = useState<{ time: string; value: number }[]>([])
  const [memoryData, setMemoryData] = useState<{ time: string; value: number }[]>([])
  const [requestsData, setRequestsData] = useState<{ time: string; success: number; error: number }[]>([])
  const [latencyData, setLatencyData] = useState<{ time: string; p50: number; p95: number; p99: number }[]>([])
  const [summary, setSummary] = useState({ cpuUsage: 0, cpuChange: 0, memoryUsage: 0, memoryChange: 0, requestRate: "0", requestChange: 0, avgLatency: 0, latencyChange: 0 })
  const [serviceHealth, setServiceHealth] = useState<{ name: string; status: "healthy" | "degraded" | "down"; requests: string; errorRate: string; latency: string }[]>([])
  const { tenantId } = useTenant()

  const loadData = useCallback(async () => {
    try {
      const result = await fetchMetrics(timeRange)
      setDataSource(result.source)
      setCpuData(result.data.cpu)
      setMemoryData(result.data.memory)
      setRequestsData(result.data.requests)
      setLatencyData(result.data.latency)
      setSummary(result.data.summary)
      setServiceHealth(result.data.serviceHealth)
    } catch {
      // Fallback to local mock data
      setDataSource("mock")
      const points = timeRange === "1h" ? 12 : timeRange === "6h" ? 18 : 24
      setCpuData(generateTimeSeries(points, 42, 20))
      setMemoryData(generateTimeSeries(points, 68, 12))
      setRequestsData(generateRequestData(points))
      setLatencyData(generateLatencyData(points))
    }
  }, [timeRange, tenantId])

  useEffect(() => {
    setIsLoading(true)
    loadData().finally(() => setIsLoading(false))
  }, [loadData])

  // Auto-refresh every 30s
  useEffect(() => {
    const id = setInterval(() => { loadData() }, 30_000)
    return () => clearInterval(id)
  }, [loadData])

  const handleRefresh = async () => {
    setIsRefreshing(true)
    await loadData()
    setIsRefreshing(false)
    toast.success("Metrics refreshed")
  }

  return (
    <div className="flex flex-col gap-6 p-8 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-foreground tracking-tight">Metrics</h1>
            <DataSourceBadge source={dataSource} />
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            System performance and resource utilization
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            className="gap-2 bg-surface-container border-border/20"
            disabled={isRefreshing}
          >
            <RefreshCcw className={cn("w-4 h-4", isRefreshing && "animate-spin")} />
            Refresh
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="gap-2 bg-surface-container border-border/20">
                <Clock className="w-4 h-4" />
                Last {timeRange}
                <ChevronDown className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-surface-container-high border-border/20">
              <DropdownMenuItem onClick={() => setTimeRange("1h")}>Last 1h</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTimeRange("6h")}>Last 6h</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTimeRange("24h")}>Last 24h</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTimeRange("7d")}>Last 7d</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTimeRange("30d")}>Last 30d</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="CPU Usage" value={String(summary.cpuUsage || 42)} suffix="%" change={summary.cpuChange || -8.2} icon={Cpu} isLoading={isLoading} />
        <MetricCard title="Memory Usage" value={String(summary.memoryUsage || 68)} suffix="%" change={summary.memoryChange || 3.1} icon={HardDrive} isLoading={isLoading} />
        <MetricCard title="Request Rate" value={summary.requestRate || "2.4K"} suffix="/min" change={summary.requestChange || 12.5} icon={Activity} isLoading={isLoading} />
        <MetricCard title="Avg Latency" value={String(summary.avgLatency || 45)} suffix="ms" change={summary.latencyChange || -15.3} icon={Clock} isLoading={isLoading} />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* CPU Chart */}
        <Card className="bg-surface-container border-border/10 animate-fade-in-up stagger-1">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Cpu className="w-4 h-4" /> CPU Utilization
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[200px]">
              {isLoading ? (
                <div className="skeleton w-full h-full rounded-lg" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={cpuData}>
                    <defs>
                      <linearGradient id="cpuGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ada3ff" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#ada3ff" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#22262f" vertical={false} />
                    <XAxis dataKey="time" {...AXIS_STYLE} />
                    <YAxis {...AXIS_STYLE} tickFormatter={(v) => `${v}%`} />
                    <Tooltip {...TOOLTIP_STYLE} />
                    <Area type="monotone" dataKey="value" stroke="#ada3ff" strokeWidth={2} fill="url(#cpuGradient)" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Memory Chart */}
        <Card className="bg-surface-container border-border/10 animate-fade-in-up stagger-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <HardDrive className="w-4 h-4" /> Memory Utilization
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[200px]">
              {isLoading ? (
                <div className="skeleton w-full h-full rounded-lg" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={memoryData}>
                    <defs>
                      <linearGradient id="memoryGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#45f2b9" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#45f2b9" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#22262f" vertical={false} />
                    <XAxis dataKey="time" {...AXIS_STYLE} />
                    <YAxis {...AXIS_STYLE} tickFormatter={(v) => `${v}%`} />
                    <Tooltip {...TOOLTIP_STYLE} />
                    <Area type="monotone" dataKey="value" stroke="#45f2b9" strokeWidth={2} fill="url(#memoryGradient)" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Requests Chart */}
        <Card className="bg-surface-container border-border/10 animate-fade-in-up stagger-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Wifi className="w-4 h-4" /> Request Volume
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[200px]">
              {isLoading ? (
                <div className="skeleton w-full h-full rounded-lg" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={requestsData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#22262f" vertical={false} />
                    <XAxis dataKey="time" {...AXIS_STYLE} />
                    <YAxis {...AXIS_STYLE} />
                    <Tooltip {...TOOLTIP_STYLE} />
                    <Bar dataKey="success" stackId="a" fill="#45f2b9" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="error" stackId="a" fill="#ff6e84" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Latency Chart */}
        <Card className="bg-surface-container border-border/10 animate-fade-in-up stagger-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Clock className="w-4 h-4" /> Response Latency (ms)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[200px]">
              {isLoading ? (
                <div className="skeleton w-full h-full rounded-lg" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={latencyData}>
                    <defs>
                      <linearGradient id="p99Gradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ff6e84" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#ff6e84" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#22262f" vertical={false} />
                    <XAxis dataKey="time" {...AXIS_STYLE} />
                    <YAxis {...AXIS_STYLE} />
                    <Tooltip {...TOOLTIP_STYLE} />
                    <Area type="monotone" dataKey="p99" stroke="#ff6e84" strokeWidth={1} fill="url(#p99Gradient)" />
                    <Area type="monotone" dataKey="p95" stroke="#f59e0b" strokeWidth={1} fill="none" />
                    <Area type="monotone" dataKey="p50" stroke="#ada3ff" strokeWidth={2} fill="none" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="flex items-center justify-center gap-6 mt-4">
              <div className="flex items-center gap-2">
                <div className="w-3 h-0.5 bg-primary rounded-full" />
                <span className="text-xs text-muted-foreground">p50</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-0.5 bg-warning rounded-full" />
                <span className="text-xs text-muted-foreground">p95</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-0.5 bg-destructive rounded-full" />
                <span className="text-xs text-muted-foreground">p99</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Services Table */}
      <Card className="bg-surface-container border-border/10 animate-fade-in-up stagger-5">
        <CardHeader>
          <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
            <Server className="w-4 h-4" /> Service Health
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border/10">
                  {["Service", "Status", "Requests", "Error Rate", "Avg Latency"].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(serviceHealth.length > 0 ? serviceHealth : FALLBACK_SERVICE_HEALTH).map((service, i) => (
                  <tr
                    key={service.name}
                    className="border-b border-border/5 hover:bg-surface-container-high/30 transition-colors animate-fade-in-up"
                    style={{ animationDelay: `${i * 0.05}s` }}
                  >
                    <td className="px-4 py-3">
                      <span className="font-mono text-sm text-foreground">{service.name}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium",
                          service.status === "healthy" ? "bg-secondary/10 text-secondary" : "bg-warning/10 text-warning"
                        )}
                      >
                        <span className={cn("w-1.5 h-1.5 rounded-full", service.status === "healthy" ? "bg-secondary" : "bg-warning")} />
                        {service.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-sm text-muted-foreground">{service.requests}</td>
                    <td className="px-4 py-3 font-mono text-sm text-muted-foreground">{service.errorRate}</td>
                    <td className="px-4 py-3 font-mono text-sm text-muted-foreground">{service.latency}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
