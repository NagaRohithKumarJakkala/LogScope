"use client"

import { Copy } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { TableRow, TableCell } from "@/components/ui/table"
import type { LogEntry } from "./log-row"

interface LogDetailPanelProps {
  log: LogEntry
  className?: string
}

export function LogDetailPanel({ log, className }: LogDetailPanelProps) {
  const fullLogData = {
    timestamp: log.timestamp,
    level: log.level.toUpperCase(),
    message: log.message,
    context: log.metadata || {
      request_id: "req_" + Math.random().toString(36).substring(2, 10),
      user_id: "usr_" + Math.floor(Math.random() * 10000),
      ip_address: "192.168.1." + Math.floor(Math.random() * 255),
      user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    },
    stack_trace:
      log.level === "error"
        ? `at ${log.service}.handleRequest (internal/${log.service}.js:44:12)\n at router.post (/v1/endpoint:12:3)`
        : undefined,
  }

  const handleCopy = () => {
    navigator.clipboard.writeText(JSON.stringify(fullLogData, null, 2))
  }

  return (
    <TableRow className={cn("bg-surface-container-lowest", className)}>
      <TableCell colSpan={4} className="p-0">
        <div className="px-12 py-6 border-b border-border/10">
          {/* Header */}
          <div className="flex items-center gap-4 mb-4">
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
              Extended Metadata
            </div>
            <div className="flex-1 h-px bg-border/10" />
            <Button
              variant="ghost"
              size="sm"
              onClick={handleCopy}
              className="text-[10px] text-primary flex items-center gap-1 hover:underline hover:bg-transparent px-0"
            >
              <Copy className="w-4 h-4" /> Copy JSON
            </Button>
          </div>

          {/* JSON Preview */}
          <pre className="font-mono text-xs leading-relaxed text-muted-foreground/80 overflow-x-auto">
            <span className="text-secondary">{"{"}</span>
            {"\n"}
            {"  "}
            <span className="text-primary">{'"timestamp"'}</span>:{" "}
            <span className="text-destructive">{`"${fullLogData.timestamp}"`}</span>,{"\n"}
            {"  "}
            <span className="text-primary">{'"level"'}</span>:{" "}
            <span className="text-destructive">{`"${fullLogData.level}"`}</span>,{"\n"}
            {"  "}
            <span className="text-primary">{'"message"'}</span>:{" "}
            <span className="text-destructive">{`"${fullLogData.message}"`}</span>,{"\n"}
            {"  "}
            <span className="text-primary">{'"context"'}</span>:{" "}
            <span className="text-secondary">{"{"}</span>
            {"\n"}
            {Object.entries(fullLogData.context || {}).map(([key, value], index, arr) => (
              <span key={key}>
                {"    "}
                <span className="text-primary">{`"${key}"`}</span>:{" "}
                <span className="text-destructive">{`"${value}"`}</span>
                {index < arr.length - 1 ? "," : ""}
                {"\n"}
              </span>
            ))}
            {"  "}
            <span className="text-secondary">{"}"}</span>
            {fullLogData.stack_trace && (
              <>
                ,{"\n"}
                {"  "}
                <span className="text-primary">{'"stack_trace"'}</span>:{" "}
                <span className="text-muted-foreground">{`"${fullLogData.stack_trace.replace(/\n/g, "\\n")}"`}</span>
              </>
            )}
            {"\n"}
            <span className="text-secondary">{"}"}</span>
          </pre>
        </div>
      </TableCell>
    </TableRow>
  )
}
