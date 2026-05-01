"use client"

import { useState } from "react"
import { Plus, Activity, Server, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

const LEVEL_OPTIONS = [
  { value: "DEBUG",    color: "bg-slate-500/15 text-slate-400 border-slate-500/20" },
  { value: "INFO",     color: "bg-blue-500/15 text-blue-400 border-blue-500/20" },
  { value: "WARN",     color: "bg-amber-500/15 text-amber-400 border-amber-500/20" },
  { value: "ERROR",    color: "bg-red-500/15 text-red-400 border-red-500/20" },
  { value: "CRITICAL", color: "bg-purple-500/15 text-purple-400 border-purple-500/20" },
]

interface AddFilterDropdownProps {
  services?: string[]
  onAdd: (label: string, value: string) => void
  className?: string
  /** Whether to show the Service section */
  showServices?: boolean
}

export function AddFilterDropdown({
  services = [],
  onAdd,
  className,
  showServices = true,
}: AddFilterDropdownProps) {
  const [svcSearch, setSvcSearch] = useState("")
  const [open, setOpen] = useState(false)

  const filteredServices = services.filter((s) =>
    s.toLowerCase().includes(svcSearch.toLowerCase())
  )

  function handleAdd(label: string, value: string) {
    onAdd(label, value)
    setOpen(false)
    setSvcSearch("")
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) setSvcSearch("")
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            "flex items-center gap-1.5 h-7 px-2.5 rounded-full",
            "text-[11px] font-bold uppercase tracking-widest",
            "text-primary border border-dashed border-primary/30",
            "hover:bg-primary/8 hover:border-primary/60 hover:text-primary",
            "transition-all duration-150",
            className
          )}
        >
          <Plus className="w-3 h-3" />
          Add Filter
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-58 p-1.5 bg-surface-container-high border border-border/20 shadow-2xl rounded-xl backdrop-blur-sm"
      >
        {/* Level section */}
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2 px-2 py-1.5 text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
            <Activity className="w-3 h-3 opacity-60" />
            Filter by Level
          </DropdownMenuLabel>

          <div className="grid grid-cols-1 gap-0.5 px-1 pb-1">
            {LEVEL_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => handleAdd("Level", opt.value)}
                className={cn(
                  "flex items-center gap-2.5 w-full px-2.5 py-1.5 rounded-lg",
                  "text-left text-xs cursor-pointer",
                  "hover:bg-surface-container-highest/70 transition-colors duration-100",
                  "focus:outline-none focus:bg-surface-container-highest"
                )}
              >
                <span
                  className={cn(
                    "inline-flex items-center px-2 py-0.5 rounded-md border",
                    "text-[10px] font-bold tracking-wider tabular-nums",
                    opt.color
                  )}
                >
                  {opt.value}
                </span>
              </button>
            ))}
          </div>
        </DropdownMenuGroup>

        {showServices && services.length > 0 && (
          <>
            <DropdownMenuSeparator className="bg-border/10 my-1" />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex items-center gap-2 px-2 py-1.5 text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                <Server className="w-3 h-3 opacity-60" />
                Filter by Service
              </DropdownMenuLabel>

              {services.length > 4 && (
                <div className="px-1.5 pb-1.5">
                  <div className="relative">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground/50" />
                    <Input
                      placeholder="Search services..."
                      value={svcSearch}
                      onChange={(e) => setSvcSearch(e.target.value)}
                      className="h-7 pl-6 text-xs bg-surface-container-highest border-border/20 rounded-lg focus-visible:ring-1 focus-visible:ring-primary/30"
                      onPointerDown={(e) => e.stopPropagation()}
                    />
                  </div>
                </div>
              )}

              <div className="max-h-44 overflow-y-auto px-1 pb-1 space-y-0.5 custom-scrollbar">
                {filteredServices.slice(0, 12).map((svc) => (
                  <button
                    key={svc}
                    onClick={() => handleAdd("Service", svc)}
                    className={cn(
                      "flex items-center gap-2 w-full px-2.5 py-1.5 rounded-lg",
                      "text-left text-xs font-mono cursor-pointer truncate",
                      "text-muted-foreground hover:text-foreground",
                      "hover:bg-surface-container-highest/70 transition-colors duration-100",
                      "focus:outline-none focus:bg-surface-container-highest"
                    )}
                  >
                    <Server className="w-3 h-3 shrink-0 opacity-40" />
                    <span className="truncate">{svc}</span>
                  </button>
                ))}
                {filteredServices.length === 0 && (
                  <p className="text-xs text-muted-foreground/50 text-center py-3 italic">
                    No services match
                  </p>
                )}
              </div>
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
