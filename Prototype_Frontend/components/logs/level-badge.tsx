import { cn } from "@/lib/utils"

type LogLevel = "info" | "warn" | "error" | "debug"

interface LevelBadgeProps {
  level: LogLevel
  className?: string
}

const levelStyles: Record<LogLevel, string> = {
  info: "bg-primary/10 text-primary border-primary/20",
  warn: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  error: "bg-destructive/10 text-destructive border-destructive/20 shadow-[0_0_8px_rgba(255,110,132,0.1)]",
  debug: "bg-muted text-muted-foreground border-border/20",
}

export function LevelBadge({ level, className }: LevelBadgeProps) {
  return (
    <span
      className={cn(
        "inline-block px-2 py-0.5 rounded text-[10px] font-bold border uppercase tracking-tighter",
        levelStyles[level],
        className
      )}
    >
      {level}
    </span>
  )
}

export type { LogLevel }
