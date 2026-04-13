"use client"

import { useState, Fragment } from "react"
import { cn } from "@/lib/utils"
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { LogRow, type LogEntry } from "./log-row"
import { LogDetailPanel } from "./log-detail-panel"

interface LogTableProps {
  logs: LogEntry[]
  className?: string
}

export function LogTable({ logs, className }: LogTableProps) {
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null)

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
          {logs.map((log) => (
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
        </TableBody>
      </Table>
    </div>
  )
}
