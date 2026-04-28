"use client"

import { useState, useEffect, useCallback } from "react"
import { TopBar } from "@/components/navigation/top-bar"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Activity,
  Database,
  AlertTriangle,
  CheckCircle,
  Server,
  TrendingUp,
  TrendingDown,
  Clock,
  ChevronDown,
  RefreshCw,
  ArrowUpRight,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  AreaChart,
  Area,
  ResponsiveContainer,
  BarChart,
  Bar,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { type DashboardStat } from "@/lib/mock-data"
import { fetchDashboard, type DashboardData } from "@/lib/api/client"
import { DataSourceBadge } from "@/components/data-source-badge"
import { useTenant } from "@/lib/tenant-context"
import { cn } from "@/lib/utils"

const iconMap: Record<string, React.ElementType> = {
  database: Database,
  "alert-triangle": AlertTriangle,
  activity: Activity,
  "check-circle": CheckCircle,
  server: Server,
}

const CHART_COLORS = {
  primary: "var(--primary)",
  secondary: "var(--secondary)",
  destructive: "var(--destructive)",
  muted: "var(--muted-foreground)",
  tooltipBg: "var(--surface-container-high)",
  tooltipBorder: "var(--border)",
  tooltipLabel: "var(--foreground)",
} as const

function generateSparkline(points: number = 12, base: number = 50, range: number = 30) {
  return Array.from({ length: points }, (_, i) => ({
    v: Math.max(0, base + Math.sin(i / 2) * range * 0.5 + (Math.random() - 0.5) * range),
  }))
}

function SkeletonCard() {
  return (
    <Card className="bg-surface-container border-border/10">
      <CardContent className="p-6">
        <div className="flex items-start justify-between mb-4">
          <div className="skeleton h-3 w-20 rounded" />
          <div className="skeleton h-10 w-10 rounded-xl" />
        </div>
        <div className="skeleton h-8 w-24 rounded mb-2" />
        <div className="skeleton h-3 w-32 rounded mb-4" />
        <div className="skeleton h-12 w-full rounded" />
      </CardContent>
    </Card>
  )
}

function StatCard({ stat, index }: { stat: DashboardStat; index: number }) {
  const Icon = iconMap[stat.icon] ?? Activity
  const isPositive = stat.trend >= 0
  const sparkData = generateSparkline(12, 50, 30)
  const TrendIcon = isPositive ? TrendingUp : TrendingDown

  return (
    <Card
      className={cn(
        "bg-surface-container border-border/10 card-glow animate-fade-in-up",
        `stagger-${index + 1}`
      )}
    >
      <CardContent className="p-6">
        <div className="flex items-start justify-between mb-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {stat.title}
          </span>
          <div className="p-2.5 rounded-xl bg-primary/8 border border-primary/10">
            <Icon className="w-4 h-4 text-primary" />
          </div>
        </div>
        <div className="animate-count-up">
          <span className="text-3xl font-bold tracking-tight text-foreground">
            {stat.value}
          </span>
        </div>
        <p className="text-xs text-muted-foreground mt-0.5 mb-3">{stat.description}</p>
        <div className="h-10 -mx-1 mb-3">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={sparkData}>
              <defs>
                <linearGradient id={`spark-${index}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={isPositive ? CHART_COLORS.secondary : CHART_COLORS.destructive} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={isPositive ? CHART_COLORS.secondary : CHART_COLORS.destructive} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="v"
                stroke={isPositive ? CHART_COLORS.secondary : CHART_COLORS.destructive}
                strokeWidth={1.5}
                fill={`url(#spark-${index})`}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="flex items-center gap-1.5 pt-2 border-t border-border/5">
          <TrendIcon className={cn("w-3.5 h-3.5", isPositive ? "text-secondary" : "text-destructive")} />
          <span className={cn("text-xs font-semibold", isPositive ? "text-secondary" : "text-destructive")}>
            {isPositive ? "+" : ""}{stat.trend.toFixed(1)}%
          </span>
          <span className="text-xs text-muted-foreground">{stat.trendLabel}</span>
        </div>
      </CardContent>
    </Card>
  )
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStat[]>([])
  const [throughputData, setThroughputData] = useState<{ time: string; cold: number; hot: number; dlq: number }[]>([])
  const [serviceHealth, setServiceHealth] = useState<{ name: string; uptime: number; requests: number; errors: number; latency: number }[]>([])
  const [vmHealth, setVmHealth] = useState<{ name: string; environment: string; state: "up" | "degraded" | "down"; lastSeen: string; lastSeenEpochMs: number; ageSeconds: number; observedEvents: number }[]>([])
  const [recentActivity, setRecentActivity] = useState<{ time: string; event: string; type: "success" | "error" | "info" }[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [timeRange, setTimeRange] = useState("24h")
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [dataSource, setDataSource] = useState<"live" | "mock" | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const { tenantId, tenantLabel } = useTenant()

  const loadData = useCallback(async () => {
    try {
      const result = await fetchDashboard(timeRange)
      setDataSource(result.source)
      setStats(result.data.stats)
      setThroughputData(result.data.throughput)
      setServiceHealth(result.data.serviceHealth)
      setVmHealth(result.data.vmHealth)
      setRecentActivity(result.data.recentActivity)
    } catch {
      setDataSource(null)
    } finally {
      setIsLoading(false)
      setIsRefreshing(false)
    }
  }, [timeRange, tenantId])

  useEffect(() => {
    setIsLoading(true)
    loadData()
  }, [loadData])

  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [])

  // Auto-refresh every 30s
  useEffect(() => {
    const interval = setInterval(loadData, 30000)
    return () => clearInterval(interval)
  }, [loadData])

  const handleRefresh = () => {
    setIsRefreshing(true)
    loadData()
  }

  return (
    <>
      <TopBar />
      <div className="flex-1 overflow-y-auto bg-background p-8">
        <div className="flex items-center justify-between mb-8 animate-fade-in">
          <div>
            <h2 className="text-2xl font-bold text-foreground tracking-tight">Dashboard</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Viewing data for <span className="text-foreground font-medium">{tenantLabel}</span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <DataSourceBadge source={dataSource} />
            <Button variant="ghost" size="icon" onClick={handleRefresh} className="text-muted-foreground hover:text-foreground" disabled={isRefreshing}>
              <RefreshCw className={cn("w-4 h-4", isRefreshing && "animate-spin")} />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="gap-2 bg-surface-container border-border/20 text-sm">
                  <Clock className="w-3.5 h-3.5" />{timeRange}<ChevronDown className="w-3.5 h-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="bg-surface-container-high border-border/20">
                <DropdownMenuItem onClick={() => setTimeRange("1h")}>1 hour</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setTimeRange("6h")}>6 hours</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setTimeRange("24h")}>24 hours</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setTimeRange("7d")}>7 days</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
          {isLoading
            ? Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)
            : stats.map((stat, i) => <StatCard key={stat.title} stat={stat} index={i} />)}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-8">
          <Card className="lg:col-span-2 bg-surface-container border-border/10 animate-fade-in-up stagger-5">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold">Pipeline Throughput</CardTitle>
                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-secondary" /> Cold Path</span>
                  <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-primary" /> Hot Path</span>
                  <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-destructive" /> DLQ</span>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={throughputData} barGap={1} margin={{ top: 4, right: 8, bottom: 20, left: 0 }}>
                  <XAxis
                    dataKey="time"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                    tick={{ fill: CHART_COLORS.muted }}
                  />
                  <YAxis
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: CHART_COLORS.muted }}
                    tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}K` : String(v)}
                    width={36}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: CHART_COLORS.tooltipBg,
                      border: `1px solid ${CHART_COLORS.tooltipBorder}`,
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                    labelStyle={{ color: CHART_COLORS.tooltipLabel }}
                    cursor={{ fill: CHART_COLORS.primary, fillOpacity: 0.08 }}
                  />
                  <Bar dataKey="cold" stackId="a" fill={CHART_COLORS.secondary} name="Cold Path" />
                  <Bar dataKey="hot" stackId="a" fill={CHART_COLORS.primary} name="Hot Path" />
                  <Bar dataKey="dlq" stackId="a" fill={CHART_COLORS.destructive} radius={[2, 2, 0, 0]} name="DLQ" />
                </BarChart>
              </ResponsiveContainer>            </CardContent>
          </Card>

          <Card className="bg-surface-container border-border/10 animate-fade-in-up stagger-6">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">Recent Activity</CardTitle>
            </CardHeader>
            <CardContent className="px-6 pb-4">
              <div className="space-y-4">
                {recentActivity.map((item, i) => (
                  <div key={i} className="flex gap-3 animate-fade-in" style={{ animationDelay: `${i * 0.08}s` }}>
                    <div className="mt-1.5 flex-shrink-0">
                      <div className={cn("w-2 h-2 rounded-full", item.type === "success" && "bg-secondary", item.type === "error" && "bg-destructive", item.type === "info" && "bg-primary")} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-foreground/90 leading-relaxed truncate">{item.event}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">{item.time}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <Card className="bg-surface-container border-border/10 animate-fade-in-up stagger-6">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold">Docker Health Checks</CardTitle>
                <Button variant="ghost" size="sm" className="text-xs text-primary gap-1 h-7">View All <ArrowUpRight className="w-3 h-3" /></Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border/10">
                      <th className="text-left py-2.5 px-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Service</th>
                      <th className="text-left py-2.5 px-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Uptime</th>
                      <th className="text-right py-2.5 px-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Reqs/min</th>
                      <th className="text-right py-2.5 px-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Errors</th>
                      <th className="text-right py-2.5 px-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">P95 Latency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {serviceHealth.map((svc, i) => (
                      <tr key={svc.name} className="border-b border-border/5 hover:bg-surface-container-highest/30 transition-colors animate-fade-in" style={{ animationDelay: `${0.3 + i * 0.05}s` }}>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
                            <span className="font-medium text-foreground text-xs">{svc.name}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <div className="w-16 h-1.5 rounded-full bg-surface-container-highest overflow-hidden">
                              <div className="h-full rounded-full bg-secondary" style={{ width: `${svc.uptime}%` }} />
                            </div>
                            <span className="text-xs text-muted-foreground">{svc.uptime}%</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right text-xs font-mono text-muted-foreground">{svc.requests.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right">
                          <span className={cn("text-xs font-mono", svc.errors > 30 ? "text-destructive" : "text-muted-foreground")}>{svc.errors}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right text-xs font-mono text-muted-foreground">{svc.latency}ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-surface-container border-border/10 animate-fade-in-up stagger-6">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold">VM Fleet Health</CardTitle>
                <Button variant="ghost" size="sm" className="text-xs text-primary gap-1 h-7">Heartbeat <ArrowUpRight className="w-3 h-3" /></Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {vmHealth.length === 0 ? (
                  <div className="rounded-xl border border-border/10 bg-surface-container-highest/30 p-4 text-sm text-muted-foreground">
                    No VM heartbeat data yet. Each VM should emit a periodic heartbeat so missing VMs can be marked down.
                  </div>
                ) : (
                  vmHealth.map((vm, i) => {
                    const liveAgeSeconds = vm.lastSeenEpochMs > 0
                      ? Math.max(0, Math.floor((nowMs - vm.lastSeenEpochMs) / 1000))
                      : vm.ageSeconds
                    const stateStyles = {
                      up: "bg-secondary/10 text-secondary",
                      degraded: "bg-warning/10 text-warning",
                      down: "bg-destructive/10 text-destructive",
                    } as const

                    return (
                      <div key={vm.name} className="rounded-xl border border-border/10 bg-surface-container-highest/20 p-4 animate-fade-in" style={{ animationDelay: `${0.32 + i * 0.05}s` }}>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <Server className="w-4 h-4 text-primary" />
                              <p className="font-mono text-sm text-foreground">{vm.name}</p>
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-1">{vm.environment} · {vm.observedEvents} events</p>
                          </div>
                          <span className={cn("inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium", stateStyles[vm.state])}>
                            <span className={cn("w-1.5 h-1.5 rounded-full", vm.state === "up" ? "bg-secondary" : vm.state === "degraded" ? "bg-warning" : "bg-destructive")} />
                            {vm.state}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3 mt-4 text-xs">
                          <div className="rounded-lg bg-background/40 border border-border/5 p-3">
                            <p className="text-muted-foreground uppercase tracking-wider text-[10px]">Last Seen</p>
                            <p className="font-mono text-foreground mt-1">{vm.lastSeen}</p>
                          </div>
                          <div className="rounded-lg bg-background/40 border border-border/5 p-3">
                            <p className="text-muted-foreground uppercase tracking-wider text-[10px]">Age</p>
                            <p className="font-mono text-foreground mt-1">{liveAgeSeconds}s</p>
                          </div>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  )
}
