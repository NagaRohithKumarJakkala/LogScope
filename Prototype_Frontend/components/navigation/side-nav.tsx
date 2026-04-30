"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useTheme } from "next-themes"
import {
  LayoutDashboard,
  Database,
  Activity,
  GitBranch,
  Bell,
  Settings,
  Sun,
  Moon,
  Check,
  Server,
  ShieldCheck,
  Bot,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { useTenant } from "@/lib/tenant-context"

const navItems = [
  { href: "/dashboard", icon: LayoutDashboard, label: "Dashboard" },
  { href: "/logs", icon: Database, label: "Logs" },
  { href: "/services", icon: Server, label: "Services Logs" },
  { href: "/metrics", icon: Activity, label: "Metrics" },
  { href: "/traces", icon: GitBranch, label: "Traces" },
  { href: "/alerts", icon: Bell, label: "Alerts" },
  { href: "/ml-chat", icon: Bot, label: "ML Chat" },
  { href: "/health", icon: ShieldCheck, label: "Health Checkups" },
]

interface SideNavProps {
  className?: string
}

export function SideNav({ className }: SideNavProps) {
  const pathname = usePathname()
  const { theme, resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const { tenantId, setTenantId, tenantInitials, tenants } = useTenant()

  useEffect(() => {
    setMounted(true)
  }, [])

  const isDarkTheme = mounted && (resolvedTheme || theme) === "dark"

  const toggleTheme = () => {
    const current = resolvedTheme || theme || "dark"
    setTheme(current === "dark" ? "light" : "dark")
  }

  return (
    <TooltipProvider delayDuration={0}>
      <aside
        className={cn(
          "fixed left-0 top-0 h-screen w-20 flex flex-col border-r border-border/15 bg-surface-container z-50",
          className
        )}
      >
        <div className="flex flex-col items-center py-6 gap-8 h-full">
          {/* Logo */}
          <Link href="/" className="text-primary font-black text-xl tracking-tighter">
            O.
          </Link>

          {/* Navigation */}
          <nav className="flex flex-col gap-4 w-full items-center">
            {navItems.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`)
              const Icon = item.icon

              return (
                <Tooltip key={item.href}>
                  <TooltipTrigger asChild>
                    <Link
                      href={item.href}
                      className={cn(
                        "group relative flex items-center justify-center w-12 h-12 rounded-xl transition-all duration-200",
                        isActive
                          ? "text-foreground bg-primary/10 border-r-2 border-primary"
                          : "text-foreground/50 hover:bg-surface-container-high hover:text-foreground"
                      )}
                    >
                      <Icon className="w-5 h-5" />
                      <span className="sr-only">{item.label}</span>
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-surface-container-highest border-border/20 text-foreground text-xs font-medium">
                    {item.label}
                  </TooltipContent>
                </Tooltip>
              )
            })}
          </nav>

          {/* Bottom Actions */}
          <div className="mt-auto flex flex-col gap-4 items-center pb-6">
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href="/settings"
                  className={cn(
                    "group flex items-center justify-center w-12 h-12 rounded-xl transition-all duration-200",
                    pathname === "/settings"
                      ? "text-foreground bg-primary/10 border-r-2 border-primary"
                      : "text-foreground/50 hover:bg-surface-container-high hover:text-foreground"
                  )}
                >
                  <Settings className="w-5 h-5" />
                  <span className="sr-only">Settings</span>
                </Link>
              </TooltipTrigger>
              <TooltipContent side="right" className="bg-surface-container-highest border-border/20 text-foreground text-xs font-medium">
                Settings
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="group flex items-center justify-center w-12 h-12 rounded-xl transition-all duration-200 text-foreground/50 hover:bg-surface-container-high hover:text-foreground"
                  title={isDarkTheme ? "Switch to light mode" : "Switch to dark mode"}
                >
                  {isDarkTheme ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
                  <span className="sr-only">Toggle theme</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" className="bg-surface-container-highest border-border/20 text-foreground text-xs font-medium">
                {isDarkTheme ? "Light mode" : "Dark mode"}
              </TooltipContent>
            </Tooltip>

            {/* Tenant Selector */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="group flex items-center justify-center transition-all duration-200 focus:outline-none">
                  <Avatar className="w-10 h-10 border border-border/20 cursor-pointer hover:ring-2 hover:ring-primary/40 transition-all">
                    <AvatarFallback className="bg-primary/20 text-primary text-sm font-bold">
                      {tenantInitials}
                    </AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="right"
                align="end"
                className="w-52 bg-surface-container-high border-border/20"
              >
                <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
                  Data Tenant Scope
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-border/10" />
                {tenants.map((t) => (
                  <DropdownMenuItem
                    key={t.id}
                    onClick={() => setTenantId(t.id)}
                    className="flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-bold text-primary">
                        {t.initials}
                      </span>
                      <span className="text-sm">{t.label}</span>
                    </div>
                    {tenantId === t.id && <Check className="w-4 h-4 text-primary" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </aside>
    </TooltipProvider>
  )
}
