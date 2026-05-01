"use client"

import { cn } from "@/lib/utils"

interface HistogramBar {
  value: number
  isError?: boolean
  isPrimary?: boolean
  label?: string // IST "HH:MM" label for this bucket
}

interface HistogramProps {
  data: HistogramBar[]
  timeLabels: string[]
  peakLabel?: string
  className?: string
  /** Called with the bucket label ("HH:MM") when a bar is clicked. Empty string = deselect. */
  onBarClick?: (label: string) => void
  /** Currently selected bar's label — that bar is highlighted, others dimmed */
  selectedBarLabel?: string | null
}

export function Histogram({
  data,
  timeLabels,
  peakLabel = "12.4k logs/min peak",
  className,
  onBarClick,
  selectedBarLabel,
}: HistogramProps) {
  const maxValue = Math.max(...data.map((d) => d.value), 1)
  const hasSelection = !!selectedBarLabel

  return (
    <div className={cn("bg-surface-container-low rounded-xl p-4 border border-border/10", className)}>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          Log Volume Over Time
        </span>
        <div className="flex items-center gap-3">
          {hasSelection && onBarClick && (
            <button
              onClick={() => onBarClick("")}
              className="text-[10px] font-medium text-primary hover:text-primary/70 transition-colors"
            >
              Filtered to {selectedBarLabel} · Clear ✕
            </button>
          )}
          <span className="text-xs font-mono text-muted-foreground">{peakLabel}</span>
        </div>
      </div>

      {/* Bars */}
      <div className="h-24 w-full flex items-end gap-[2px] px-2">
        {data.map((bar, index) => {
          const heightPercent = maxValue > 0 ? (bar.value / maxValue) * 100 : 0
          const isSelected = hasSelection && bar.label === selectedBarLabel
          const isDimmed = hasSelection && !isSelected

          let bgClass: string
          if (isSelected) {
            bgClass = "bg-primary ring-1 ring-primary/60 ring-inset"
          } else if (isDimmed) {
            bgClass = "bg-border/15 opacity-40"
          } else if (bar.isError) {
            bgClass = "bg-destructive/60 hover:bg-destructive/80"
          } else if (bar.isPrimary) {
            bgClass = "bg-primary/70 hover:bg-primary"
          } else if (heightPercent > 60) {
            bgClass = "bg-primary/50 hover:bg-primary/70"
          } else if (heightPercent > 30) {
            bgClass = "bg-primary/35 hover:bg-primary/55"
          } else {
            bgClass = "bg-border/30 hover:bg-primary/40"
          }

          const clickable = !!onBarClick && !!bar.label

          return (
            <div
              key={index}
              className={cn(
                "flex-1 rounded-t-sm transition-all duration-150",
                clickable && "cursor-pointer",
                bgClass
              )}
              style={{ height: `${Math.max(heightPercent, 2)}%` }}
              title={
                bar.label
                  ? `${bar.label}: ${bar.value > 0 ? bar.value + " logs" : "no data"}`
                  : bar.value > 0
                  ? `${bar.value} logs`
                  : "no data"
              }
              onClick={() => {
                if (clickable) {
                  onBarClick(isSelected ? "" : bar.label!)
                }
              }}
            />
          )
        })}
      </div>

      {/* Time Labels */}
      <div className="flex justify-between mt-2 px-2 text-[10px] text-muted-foreground font-mono">
        {timeLabels.map((label, index) => (
          <span key={index}>{label}</span>
        ))}
      </div>
    </div>
  )
}
