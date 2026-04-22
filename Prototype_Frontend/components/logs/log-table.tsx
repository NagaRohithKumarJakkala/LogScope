"use client"

import { useState, Fragment, useEffect, useRef } from "react"
import { cn } from "@/lib/utils"
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
  TableCell,
} from "@/components/ui/table"
import { LogRow, type LogEntry } from "./log-row"
import { LogDetailPanel } from "./log-detail-panel"

interface LogTableProps {
  logs: LogEntry[]
  className?: string
}

export function LogTable({ logs, className }: LogTableProps) {
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(50)
  const observerTarget = useRef<HTMLTableRowElement>(null)

  // Reset visible count when logs change (e.g., new search or page change)
  useEffect(() => {
    setVisibleCount(50)
    setSelectedLogId(null)
  }, [logs])

  useEffect(() => {
    const target = observerTarget.current
    if (!target) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + 50, logs.length))
        }
      },
      { threshold: 0.1, rootMargin: "200px" }
    )

    observer.observe(target)
    return () => observer.disconnect()
  }, [logs.length])

  const visibleLogs = logs.slice(0, visibleCount)

  return (
    <div
      className={cn(
        "bg-surface-container rounded-xl border border-border/10 overflow-hidden",
        className
      )}
    >
      <Table>
        <TableHeader>
          <TableRow className="bg-surface-container-high/50 border-b border-border/10 hover:bg-surface-container-high/50">
            <TableHead className="px-4 py-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              Time
            </TableHead>
            <TableHead className="px-4 py-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              Service
            </TableHead>
            <TableHead className="px-4 py-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground text-center w-24">
              Level
            </TableHead>
            <TableHead className="px-4 py-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              Message
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visibleLogs.map((log) => (
            <Fragment key={log.id}>
              <LogRow
                log={log}
                isSelected={selectedLogId === log.id}
                onClick={() =>
                  setSelectedLogId(selectedLogId === log.id ? null : log.id)
                }
              />
              {selectedLogId === log.id && (
                <LogDetailPanel log={log} />
              )}
            </Fragment>
          ))}
          {visibleCount < logs.length && (
            <TableRow ref={observerTarget}>
              <TableCell colSpan={4} className="h-8 text-center" />
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  )
}
