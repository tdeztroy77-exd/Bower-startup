"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  BarChart3,
  Briefcase,
  Building2,
  House,
  LifeBuoy,
  Settings,
  Wallet,
  Wrench,
} from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * The workspace rail.
 *
 * A narrow white strip on the far left, shared by every dashboard page. Like
 * ClickUp's rail: an icon tile with a small label under it, for the places
 * people go most, and account shortcuts pinned to the bottom. The full
 * sidebar sits next to it; collapsing that sidebar leaves this rail so a
 * person never loses their place in the workspace.
 */

const railItems = [
  { name: "Home", href: "/dashboard", icon: House },
  { name: "Properties", href: "/dashboard/properties", icon: Building2 },
  { name: "Finances", href: "/dashboard/finances", icon: Wallet },
  { name: "Maintenance", href: "/dashboard/maintenance", icon: Wrench },
  { name: "Reports", href: "/dashboard/reports", icon: BarChart3 },
  { name: "Company", href: "/dashboard/company", icon: Briefcase },
  { name: "Settings", href: "/dashboard/settings", icon: Settings },
]

function isActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/dashboard"
  return pathname === href || pathname.startsWith(`${href}/`)
}

function initials(name?: string | null, email?: string): string {
  const src = (name || email || "").trim()
  if (!src) return "?"
  return (
    src
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || "")
      .join("") || "?"
  )
}

export function IconRail({
  userName,
  userEmail,
  companyName,
}: {
  userName?: string | null
  userEmail?: string
  companyName?: string | null
}) {
  const pathname = usePathname() || "/dashboard"

  return (
    <aside
      aria-label="Workspace shortcuts"
      className="fixed bottom-0 left-0 top-14 z-40 hidden w-[var(--bower-rail-w,64px)] flex-col items-center border-r border-white/10 bg-[var(--brand-ink)] py-3 text-white md:flex"
    >
      <nav aria-label="Primary sections" className="flex w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-1.5">
        {railItems.map((item) => {
          const active = isActive(pathname, item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className="group flex w-full flex-col items-center gap-1 rounded-xl px-1 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                className={cn(
                  "grid size-8 place-items-center rounded-[10px] transition-colors duration-150",
                  active
                    ? "bg-white text-[var(--brand-ink)]"
                    : "text-white/70 group-hover:bg-white/10 group-hover:text-white",
                )}
              >
                <item.icon className="size-[18px]" strokeWidth={1.9} />
              </span>
              <span
                className={cn(
                  "max-w-full truncate text-[9.5px] leading-3 tracking-[-0.01em]",
                  active ? "font-semibold text-white" : "font-medium text-white/65",
                )}
              >
                {item.name}
              </span>
            </Link>
          )
        })}
      </nav>

      <div className="flex w-full flex-col items-center gap-1 border-t border-border/60 px-1.5 pt-2">
        <Link
          href="/help"
          aria-label="Help and support"
          className="group flex w-full flex-col items-center gap-1 rounded-xl px-1 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="grid size-8 place-items-center rounded-[10px] text-white/70 transition-colors group-hover:bg-white/10 group-hover:text-white">
            <LifeBuoy className="size-[18px]" strokeWidth={1.9} />
          </span>
          <span className="text-[9.5px] font-medium leading-3 text-white/65">Help</span>
        </Link>
        <Link
          href="/dashboard/settings"
          aria-label={userName || companyName || "Account"}
          title={userName || companyName || "Account"}
          className="mt-1 grid size-8 place-items-center rounded-full bg-white/15 text-[11px] font-semibold text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          {initials(userName, userEmail)}
        </Link>
      </div>
    </aside>
  )
}
