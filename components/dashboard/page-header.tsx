import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * The page heading row.
 *
 * A large, quiet title with one line of context on the left and page actions
 * on the right — the same rhythm ClickUp uses inside its canvas. Pages that
 * only pass a description still get the compact row they had before.
 */
export function PageHeader({
  title,
  eyebrow,
  description,
  actions,
  className,
}: {
  eyebrow?: string
  title?: string
  description?: string
  actions?: ReactNode
  className?: string
}) {
  return (
    <header
      className={cn(
        "flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {eyebrow}
          </p>
        ) : null}
        {title ? (
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[30px]">
            {title}
          </h1>
        ) : null}
        {description ? (
          <p
            className={cn(
              "max-w-2xl text-[13.5px] leading-6 text-muted-foreground",
              title ? "mt-1.5" : "font-medium tracking-[-0.01em]",
            )}
          >
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  )
}
