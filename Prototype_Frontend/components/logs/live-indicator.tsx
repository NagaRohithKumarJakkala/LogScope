import { cn } from "@/lib/utils"

interface LiveIndicatorProps {
  isLive?: boolean
  className?: string
}

export function LiveIndicator({ isLive = true, className }: LiveIndicatorProps) {
  if (!isLive) return null

  return (
    <div className={cn("flex items-center gap-1", className)}>
      <span className="w-2 h-2 rounded-full bg-secondary animate-pulse shadow-[0_0_8px_var(--secondary)]" />
      <span className="text-[10px] font-bold uppercase tracking-widest text-secondary">
        Live
      </span>
    </div>
  )
}
