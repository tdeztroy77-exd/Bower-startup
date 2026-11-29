import Link from "next/link"
import type { LucideIcon } from "lucide-react"
import { ArrowRight } from "lucide-react"
import { cn } from "@/lib/utils"

export interface QueueItem {
  id: string
  title: string
  meta: string
  value?: string
  valueLabel?: string
  icon: LucideIcon
  href: string
  severity: "urgent" | "soon" | "normal"
}

const RAIL: Record<QueueItem["severity"], string> = {
  urgent: "bg-destructive",
  soon: "bg-warning",
  normal: "bg-border",
}

const TILE: Record<QueueItem["severity"], string> = {
  urgent: "bg-destructive/10 text-destructive",
  soon: "bg-warning/12 text-warning",
  normal: "bg-secondary text-primary",
}

/**
 * The work queue — the first thing on the dashboard after the pulse.
 *
 * A queue is a list of things to do, not a grid of metrics. Each row is a
 * single button: a severity rail, one icon, what it is, who or how much it
 * involves, and the value at stake. Rows are ordered by cost, because that
 * is the order a landlord works in.
 */
export function WorkQueue({ items, empty }: { items: QueueItem[]; empty?: React.ReactNode }) {
  if (!items.length) {
    return <>{empty}</>
  }

  return (
    <ul className="divide-y divide-border/70">
      {items.map((item) => (
        <li key={item.id}>
          <Link
            href={item.href}
            className="group flex h-14 items-center gap-3 px-4 transition-colors hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span
              aria-hidden="true"
              className={cn("h-8 w-[3px] shrink-0 rounded-full", RAIL[item.severity])}
            />
            <span
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-lg",
                TILE[item.severity],
              )}
            >
              <item.icon className="size-4" strokeWidth={1.9} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium text-foreground">
                {item.title}
              </span>
              <span className="block truncate text-[11.5px] text-muted-foreground">{item.meta}</span>
            </span>
            {item.value ? (
              <span className="shrink-0 text-right">
                <span className="block text-[13px] font-semibold tabular text-foreground">
                  {item.value}
                </span>
                {item.valueLabel ? (
                  <span className="block text-[10.5px] text-muted-foreground">{item.valueLabel}</span>
                ) : null}
              </span>
            ) : null}
            <ArrowRight
              className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
              aria-hidden="true"
            />
          </Link>
        </li>
      ))}
    </ul>
  )
}
