import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * Section wrapper shared across workspace pages.
 *
 * `surface` is the default: a modular card on the canvas — rounded, white,
 * with a hairline border and a quiet shadow, and a header that stays separate
 * from its body. `plain` is fully open: no card and no padding, for layouts
 * that supply their own spacing and dividers.
 */
export function Panel({
  title,
  description,
  action,
  children,
  className,
  contentClassName,
  footer,
  divided = true,
  bodyClassName,
  variant = "surface",
}: {
  title?: ReactNode
  description?: ReactNode
  action?: ReactNode
  children?: ReactNode
  className?: string
  contentClassName?: string
  bodyClassName?: string
  footer?: ReactNode
  divided?: boolean
  variant?: "surface" | "plain"
}) {
  const hasHeader = Boolean(title || description || action)
  const plain = variant === "plain"

  return (
    <section
      className={cn(
        "flex min-w-0 flex-col",
        plain
          ? "overflow-visible rounded-none border-0 bg-transparent shadow-none"
          : "overflow-hidden rounded-2xl border border-border/70 bg-card shadow-[0_1px_2px_rgba(12,20,17,0.04)]",
        className,
      )}
    >
      {hasHeader ? (
        <div
          className={cn(
            plain
              ? "flex flex-wrap items-start justify-between gap-3 px-0 py-3"
              : "flex flex-wrap items-start justify-between gap-3 px-5 pb-3 pt-4",
            divided && "border-b border-border/70",
          )}
        >
          <div className="min-w-0">
            {title ? (
              <h2 className="text-[15px] font-semibold leading-6 tracking-[-0.01em] text-foreground">
                {title}
              </h2>
            ) : null}
            {description ? (
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {action ? <div className="flex shrink-0 items-center gap-1.5">{action}</div> : null}
        </div>
      ) : null}
      <div
        className={cn(
          plain ? "min-w-0 flex-1 px-0 py-3" : "min-w-0 flex-1 px-5 pb-5 pt-1",
          bodyClassName,
          contentClassName,
        )}
      >
        {children}
      </div>
      {footer ? (
        <div className={cn("border-t border-border/70 px-5 py-3", plain && "px-0")}>{footer}</div>
      ) : null}
    </section>
  )
}
