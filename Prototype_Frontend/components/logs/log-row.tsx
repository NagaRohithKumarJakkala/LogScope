"use client"

import { cn } from "@/lib/utils"
import { LevelBadge, type LogLevel } from "./level-badge"
import { TableRow, TableCell } from "@/components/ui/table"

export interface LogEntry {
  id: string
  timestamp: string
  service: string
  level: LogLevel
  message: string
  metadata?: Record<string, unknown>
}

interface LogRowProps {
  log: LogEntry
  isExpanded?: boolean
  isSelected?: boolean
  onClick?: () => void
  className?: string
}

export function LogRow({
  log,
  isExpanded = false,
  isSelected = false,
  onClick,
  className,
}: LogRowProps) {
  return (
    <TableRow
      onClick={onClick}
      className={cn(
        "border-b border-border/5 hover:bg-surface-container-highest/30 transition-colors cursor-pointer",
        isSelected && "bg-surface-container-highest/40",
        log.level === "error" && isSelected && "border-l-2 border-l-destructive",
        className
      )}
    >
      <TableCell className="px-4 py-2 font-mono text-xs text-muted-foreground">
        {log.timestamp}
      </TableCell>
      <TableCell className="px-4 py-2 text-xs font-semibold text-primary">
        {log.service}
      </TableCell>
      <TableCell className="px-4 py-2 text-center">
        <LevelBadge level={log.level} />
      </TableCell>
      <TableCell className="px-4 py-2 font-mono text-xs text-foreground truncate max-w-xl">
        {log.message}
      </TableCell>
    </TableRow>
  )
}
