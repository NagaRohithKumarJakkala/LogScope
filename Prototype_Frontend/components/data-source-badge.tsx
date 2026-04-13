"use client"

import { cn } from "@/lib/utils"

export function DataSourceBadge({ source }: { source: "live" | "mock" | null }) {
  if (!source) return null

  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border",
        source === "live"
          ? "bg-secondary/10 text-secondary border-secondary/20"
          : "bg-warning/10 text-warning border-warning/20"
      )}
    >
      <span
        className={cn(
          "w-1.5 h-1.5 rounded-full",
          source === "live" ? "bg-secondary animate-pulse" : "bg-warning"
        )}
      />
      {source === "live" ? "Live" : "Demo"}
    </div>
  )
}
