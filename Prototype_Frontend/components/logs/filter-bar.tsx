"use client"

import type { ReactNode } from "react"
import { Plus, Clock, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { FilterChip } from "./filter-chip"
import { LiveIndicator } from "./live-indicator"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

interface Filter {
  id: string
  label: string
  value: string
}

const TIME_RANGE_OPTIONS = [
  { label: "Last 1 hour",  value: "1h" },
  { label: "Last 6 hours", value: "6h" },
  { label: "Last 24 hours", value: "24h" },
  { label: "Last 7 days",  value: "7d" },
]

interface FilterBarProps {
  filters: Filter[]
  onRemoveFilter?: (id: string) => void
  onAddFilter?: () => void
  timeRange?: string        // api value: "1h" | "6h" | "24h" | "7d"
  onTimeRangeChange?: (value: string) => void
  isLive?: boolean
  className?: string
  children?: ReactNode
}

export function FilterBar({
  filters,
  onRemoveFilter,
  onAddFilter,
  timeRange = "6h",
  onTimeRangeChange,
  isLive = true,
  className,
  children,
}: FilterBarProps) {
  const currentLabel =
    TIME_RANGE_OPTIONS.find((o) => o.value === timeRange)?.label ?? `Last ${timeRange}`

  return (
    <div
      className={cn(
        "px-8 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-border/5",
        className
      )}
    >
      {/* Active Filters */}
      <div className="flex items-center gap-2 flex-wrap">
        {filters.map((filter) => (
          <FilterChip
            key={filter.id}
            label={filter.label}
            value={filter.value}
            onRemove={() => onRemoveFilter?.(filter.id)}
          />
        ))}
        {children ?? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onAddFilter}
            className="ml-2 flex items-center gap-1 text-primary text-xs font-bold uppercase tracking-widest hover:underline hover:bg-transparent px-0"
          >
            <Plus className="w-4 h-4" /> Add Filter
          </Button>
        )}
      </div>

      {/* Time & Live Status */}
      <div className="flex items-center gap-4">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="flex items-center gap-2 text-muted-foreground text-xs font-medium hover:text-foreground px-2"
            >
              <Clock className="w-4 h-4" />
              {currentLabel}
              <ChevronDown className="w-3 h-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="bg-surface-container-high border-border/20">
            {TIME_RANGE_OPTIONS.map((opt) => (
              <DropdownMenuItem
                key={opt.value}
                onClick={() => onTimeRangeChange?.(opt.value)}
                className={cn(
                  "text-xs cursor-pointer",
                  timeRange === opt.value && "text-primary font-semibold"
                )}
              >
                {opt.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="h-4 w-px bg-border/20" />
        <LiveIndicator isLive={isLive} />
      </div>
    </div>
  )
}
