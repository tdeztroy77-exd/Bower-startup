"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"

const SECTIONS = [
  { name: "People", href: "/dashboard/company", exact: true },
  { name: "Allocation", href: "/dashboard/company/allocation", exact: false },
  { name: "Chat", href: "/dashboard/company/chat", exact: false },
  { name: "Calendar", href: "/dashboard/company/calendar", exact: false },
]

/**
 * The company section rail.
 *
 * The company is not one page -- it is a workspace with four
 * surfaces. A single page with everything on it would be a wall;
 * four surfaces with no way to move between them would be four
 * pages that feel like separate products.
 *
 * The rail is a tab bar rather than a stack of cards: the sections
 * are peers, and peers belong on one line.
 */
export function CompanyNav({ className }: { className?: string }) {
  const pathname = usePathname()

  return (
    <nav
      aria-label="Company sections"
      className={cn(
        "flex items-center gap-1 overflow-x-auto border-b border-border/70",
        className,
      )}
    >
      {SECTIONS.map((section) => {
        const active = section.exact
          ? pathname === section.href
          : pathname === section.href || pathname.startsWith(section.href + "/")

        return (
          <Link
            key={section.href}
            href={section.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative whitespace-nowrap px-3.5 py-2.5 text-[13px] font-medium transition-colors duration-200",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
              active
                ? "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-[2px] after:rounded-full after:bg-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {section.name}
          </Link>
        )
      })}
    </nav>
  )
}
