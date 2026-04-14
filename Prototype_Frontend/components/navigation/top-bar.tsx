"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { useTheme } from "next-themes"
import { Terminal, HelpCircle, Sun, Moon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { toast } from "sonner"

const subNavItems = [
  { href: "/logs", label: "Explorer" },
  { href: "/logs/live", label: "Live Tail" },
  { href: "/logs/patterns", label: "Patterns" },
]

interface TopBarProps {
  className?: string
  query?: string
  onQueryChange?: (query: string) => void
  onRunQuery?: () => void
}

export function TopBar({ className, query = "", onQueryChange, onRunQuery }: TopBarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const { theme, resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const isLogsRoute = pathname === "/logs" || pathname.startsWith("/logs/")

  useEffect(() => {
    setMounted(true)
  }, [])

  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" })
    } catch {
      // Ignore logout endpoint failures and still route to login.
    }
    toast.success("Signed out")
    router.push("/login")
    router.refresh()
  }

  const toggleTheme = () => {
    const current = resolvedTheme || theme || "dark"
    setTheme(current === "dark" ? "light" : "dark")
  }

  return (
    <header
      className={cn(
        "w-full h-16 sticky top-0 bg-background/80 backdrop-blur-xl flex items-center justify-between px-8 border-b border-border/15 z-40",
        className
      )}
    >
      <div className="flex items-center gap-8 flex-1">
        {/* Brand */}
        <h1 className="font-bold text-foreground tracking-tight text-lg whitespace-nowrap">
          Obsidian Intelligence
        </h1>

        {/* Query Input — only on logs routes */}
        {isLogsRoute && (
          <div className="flex-1 max-w-2xl relative group animate-fade-in">
            <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none text-muted-foreground group-focus-within:text-primary transition-colors">
              <Terminal className="w-4 h-4" />
            </div>
            <Input
              type="text"
              value={query}
              onChange={(e) => onQueryChange?.(e.target.value)}
              placeholder="QUERY { service='auth-api' | level='ERROR' | stats count() by path }"
              className="w-full bg-surface-container-low border-border/10 rounded-lg py-2 pl-10 pr-4 text-sm font-mono focus:ring-1 focus:ring-primary/40 focus:border-primary/40 placeholder:text-muted-foreground/40"
              onKeyDown={(e) => { if (e.key === "Enter") onRunQuery?.() }}
            />
          </div>
        )}

        {/* Sub Navigation — only on logs routes */}
        {isLogsRoute && (
          <nav className="hidden lg:flex items-center gap-6">
            {subNavItems.map((item) => {
              const isActive = pathname === item.href
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "text-sm font-medium pb-4 translate-y-2 transition-all",
                    isActive
                      ? "text-primary border-b-2 border-primary"
                      : "text-foreground/70 hover:text-foreground"
                  )}
                >
                  {item.label}
                </Link>
              )
            })}
          </nav>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-4 ml-6">
        <Button
          variant="outline"
          size="sm"
          className="bg-surface-container border-border/20"
          onClick={handleSignOut}
        >
          Sign out
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground"
          onClick={toggleTheme}
          title={mounted && (resolvedTheme || theme) === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          {mounted && (resolvedTheme || theme) === "dark" ? (
            <Sun className="w-5 h-5" />
          ) : (
            <Moon className="w-5 h-5" />
          )}
          <span className="sr-only">Toggle theme</span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground"
          onClick={() => toast.info("Help & documentation coming soon")}
        >
          <HelpCircle className="w-5 h-5" />
          <span className="sr-only">Help</span>
        </Button>
        {isLogsRoute && (
          <Button
            onClick={onRunQuery}
            className="bg-primary hover:bg-primary/90 text-primary-foreground px-4 py-1.5 rounded-lg text-sm font-semibold animate-fade-in"
          >
            Run Query
          </Button>
        )}
      </div>
    </header>
  )
}
