"use client"

import { useState, useMemo, useEffect, useCallback } from "react"
import {
  Bell,
  BellOff,
  Plus,
  Search,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Clock,
  ChevronDown,
  MoreHorizontal,
  Trash2,
  Edit,
  Eye,
  EyeOff,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { SAMPLE_ALERTS, type AlertRule } from "@/lib/mock-data"
import { fetchAlerts, type AlertData } from "@/lib/api/client"
import { DataSourceBadge } from "@/components/data-source-badge"
import { useTenant } from "@/lib/tenant-context"
import { toast } from "sonner"

const severityConfig = {
  critical: { icon: AlertCircle, color: "text-destructive", bg: "bg-destructive/10", border: "border-destructive/20" },
  warning: { icon: AlertTriangle, color: "text-warning", bg: "bg-warning/10", border: "border-warning/20" },
  info: { icon: Bell, color: "text-primary", bg: "bg-primary/10", border: "border-primary/20" },
}

const statusConfig = {
  firing: { label: "Firing", color: "bg-destructive text-destructive-foreground" },
  resolved: { label: "Resolved", color: "bg-secondary/20 text-secondary" },
  pending: { label: "Pending", color: "bg-muted text-muted-foreground" },
}

function AlertCard({
  alert,
  onToggle,
  onDelete,
}: {
  alert: AlertRule
  onToggle: (id: string) => void
  onDelete: (id: string) => void
}) {
  const severity = severityConfig[alert.severity]
  const status = statusConfig[alert.status]
  const Icon = severity.icon

  return (
    <Card
      className={cn(
        "bg-surface-container border transition-all card-glow animate-fade-in-up",
        alert.enabled ? severity.border : "border-border/10 opacity-60"
      )}
    >
      <CardContent className="p-4">
        <div className="flex items-start gap-4">
          <div className={cn("p-2 rounded-lg", severity.bg)}>
            <Icon className={cn("w-5 h-5", severity.color)} />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-foreground">{alert.name}</h3>
              <Badge className={cn("text-xs", status.color)}>{status.label}</Badge>
              {!alert.enabled && (
                <Badge variant="outline" className="text-xs border-border/20 text-muted-foreground">
                  Disabled
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-1">{alert.description}</p>

            <div className="flex items-center gap-4 mt-3 text-xs text-muted-foreground">
              <span className="px-2 py-0.5 rounded bg-surface-container-highest font-mono">
                {alert.service}
              </span>
              <span className="font-mono">{alert.condition}</span>
            </div>

            <div className="flex items-center gap-4 mt-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock className="w-3.5 h-3.5" />
                {alert.lastTriggered
                  ? `Last triggered ${new Date(alert.lastTriggered).toLocaleString()}`
                  : "Never triggered"}
              </div>
              <div className="flex items-center gap-1">
                {alert.notificationChannels.map((channel) => (
                  <span
                    key={channel}
                    className="px-1.5 py-0.5 text-[10px] rounded bg-surface-container-highest text-muted-foreground"
                  >
                    {channel}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Switch
              checked={alert.enabled}
              onCheckedChange={() => onToggle(alert.id)}
              aria-label={`Toggle ${alert.name} alert`}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="bg-surface-container-high border-border/20">
                <DropdownMenuItem onClick={() => toast.info(`Editing "${alert.name}"...`)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onToggle(alert.id)}>
                  {alert.enabled ? (
                    <>
                      <EyeOff className="w-4 h-4 mr-2" />
                      Disable
                    </>
                  ) : (
                    <>
                      <Eye className="w-4 h-4 mr-2" />
                      Enable
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={() => onDelete(alert.id)}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default function AlertsPage() {
  const [alertsState, setAlertsState] = useState<AlertRule[]>(SAMPLE_ALERTS)
  const [searchQuery, setSearchQuery] = useState("")
  const [filter, setFilter] = useState<"all" | "firing" | "resolved">("all")
  const [dataSource, setDataSource] = useState<"live" | "mock" | null>(null)
  const { tenantId } = useTenant()

  const loadAlerts = useCallback(async () => {
    try {
      const result = await fetchAlerts()
      setDataSource(result.source)
      const mapped: AlertRule[] = result.data.map((a: AlertData) => ({
        id: a.id,
        name: a.name,
        description: a.description,
        severity: a.severity,
        status: a.status,
        service: a.service,
        condition: a.condition,
        lastTriggered: a.lastTriggered,
        enabled: a.enabled,
        notificationChannels: a.notificationChannels,
      }))
      setAlertsState(mapped)
    } catch {
      setDataSource("mock")
      setAlertsState(SAMPLE_ALERTS)
    }
  }, [tenantId])

  useEffect(() => {
    loadAlerts()
  }, [loadAlerts])

  // Auto-refresh every 30s
  useEffect(() => {
    const id = setInterval(() => { loadAlerts() }, 30_000)
    return () => clearInterval(id)
  }, [loadAlerts])

  const toggleAlert = (id: string) => {
    setAlertsState((prev) =>
      prev.map((alert) => {
        if (alert.id !== id) return alert
        const next = { ...alert, enabled: !alert.enabled }
        toast(next.enabled ? `"${alert.name}" enabled` : `"${alert.name}" disabled`, {
          icon: next.enabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />,
        })
        return next
      })
    )
  }

  const deleteAlert = (id: string) => {
    const alert = alertsState.find((a) => a.id === id)
    setAlertsState((prev) => prev.filter((a) => a.id !== id))
    if (alert) {
      toast.success(`"${alert.name}" deleted`, {
        action: {
          label: "Undo",
          onClick: () => {
            setAlertsState((prev) => [...prev, alert])
            toast.info(`"${alert.name}" restored`)
          },
        },
      })
    }
  }

  const filteredAlerts = useMemo(() => {
    return alertsState.filter((alert) => {
      const matchesSearch =
        alert.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        alert.service.toLowerCase().includes(searchQuery.toLowerCase())
      const matchesFilter =
        filter === "all" ||
        (filter === "firing" && alert.status === "firing") ||
        (filter === "resolved" && alert.status === "resolved")
      return matchesSearch && matchesFilter
    })
  }, [alertsState, searchQuery, filter])

  const firingCount = alertsState.filter((a) => a.status === "firing" && a.enabled).length
  const resolvedCount = alertsState.filter((a) => a.status === "resolved").length
  const totalEnabled = alertsState.filter((a) => a.enabled).length

  return (
    <div className="flex flex-col gap-6 p-8 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-foreground tracking-tight">Alerts</h1>
            <DataSourceBadge source={dataSource} />
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Monitor and manage alert rules across your services
          </p>
        </div>
        <Button
          className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          onClick={() => toast.info("Create alert dialog coming soon")}
        >
          <Plus className="w-4 h-4" />
          Create Alert
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { icon: AlertCircle, bg: "bg-destructive/10", color: "text-destructive", value: firingCount, label: "Currently Firing" },
          { icon: CheckCircle2, bg: "bg-secondary/10", color: "text-secondary", value: resolvedCount, label: "Resolved Today" },
          { icon: Bell, bg: "bg-primary/10", color: "text-primary", value: totalEnabled, label: "Active Rules" },
          { icon: BellOff, bg: "bg-muted", color: "text-muted-foreground", value: alertsState.length - totalEnabled, label: "Disabled Rules" },
        ].map((stat, i) => (
          <Card key={stat.label} className="bg-surface-container border-border/10 animate-fade-in-up" style={{ animationDelay: `${i * 0.06}s` }}>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className={cn("p-2 rounded-lg", stat.bg)}>
                  <stat.icon className={cn("w-4 h-4", stat.color)} />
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
            placeholder="Search alerts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 bg-surface-container border-border/20 placeholder:text-muted-foreground/50"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="gap-2 bg-surface-container border-border/20">
              Status: {filter === "all" ? "All" : filter === "firing" ? "Firing" : "Resolved"}
              <ChevronDown className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="bg-surface-container-high border-border/20">
            <DropdownMenuItem onClick={() => setFilter("all")}>All</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setFilter("firing")}>Firing</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setFilter("resolved")}>Resolved</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Alerts List */}
      <div className="flex flex-col gap-4">
        {filteredAlerts.length > 0 ? (
          filteredAlerts.map((alert) => (
            <AlertCard key={alert.id} alert={alert} onToggle={toggleAlert} onDelete={deleteAlert} />
          ))
        ) : (
          <Card className="bg-surface-container border-border/10">
            <CardContent className="p-8 text-center">
              <Bell className="w-12 h-12 text-muted-foreground/50 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-foreground">No alerts found</h3>
              <p className="text-sm text-muted-foreground mt-1">
                {searchQuery
                  ? "Try adjusting your search or filters"
                  : "Create your first alert to start monitoring"}
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
