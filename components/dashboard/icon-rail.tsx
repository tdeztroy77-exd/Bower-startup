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
import { useSidebarState } from "@/components/dashboard/sidebar-state"

/**
 * The workspace rail.
 *
 * A narrow dark strip on the far left, shared by every dashboard page. Like
 * ClickUp's rail: an icon tile with a small label under it, for the places
 * people go most, and account shortcuts pinned to the bottom.
 *
 * Hovering or focusing a rail item previews that section's menu in the main
 * sidebar, so a person can look through Finances or Settings without leaving
 * the page they are on. Moving away returns the sidebar to the current page.
 */

const railItems = [
  { name: "Home", href: "/dashboard", icon: House, group: "Portfolio", previewTitle: "Home" },
  { name: "Properties", href: "/dashboard/properties", icon: Building2, group: "Portfolio", previewTitle: "Properties" },
  { name: "Finances", href: "/dashboard/finances", icon: Wallet, group: "Money", previewTitle: "Finances" },
  { name: "Maintenance", href: "/dashboard/maintenance", icon: Wrench, group: "Operations", previewTitle: "Maintenance" },
  { name: "Reports", href: "/dashboard/reports", icon: BarChart3, group: "Operations", previewTitle: "Reports" },
  { name: "Company", href: "/dashboard/company", icon: Briefcase, group: "Organisation", previewTitle: "Company" },
  { name: "Settings", href: "/dashboard/settings", icon: Settings, group: "Settings", previewTitle: "All settings" },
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
  const {
    preview,
    openPreview,
    cancelPreviewClose,
    schedulePreviewClose,
    clearPreview,
  } = useSidebarState()

  return (
    <aside
      aria-label="Workspace shortcuts"
      onMouseEnter={cancelPreviewClose}
      onMouseLeave={schedulePreviewClose}
      className="fixed bottom-0 left-0 top-12 z-40 hidden w-[var(--bower-rail-w,72px)] flex-col items-center border-r border-white/10 bg-[var(--brand-ink)] py-2.5 text-white md:flex"
    >
      <nav aria-label="Primary sections" className="flex w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-1.5 py-1">
        {railItems.map((item) => {
          const active = preview ? preview.key === item.href : isActive(pathname, item.href)
          const previewing = preview?.key === item.href
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              aria-describedby={previewing ? "rail-preview-status" : undefined}
              onMouseEnter={() =>
                openPreview({ key: item.href, group: item.group, title: item.previewTitle })
              }
              onFocus={() =>
                openPreview({ key: item.href, group: item.group, title: item.previewTitle })
              }
              onBlur={schedulePreviewClose}
              onClick={clearPreview}
              className="group flex w-full flex-col items-center gap-1 rounded-xl px-0.5 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                  "w-full text-center text-[9px] leading-[11px] tracking-[-0.02em]",
                  active ? "font-semibold text-white" : "font-medium text-white/65",
                )}
              >
                {item.name}
              </span>
            </Link>
          )
        })}
      </nav>

      <span id="rail-preview-status" className="sr-only" aria-live="polite">
        {preview ? `Showing ${preview.title} menu` : ""}
      </span>

      <div className="flex w-full flex-col items-center gap-1 border-t border-white/10 px-1.5 pt-2">
        <Link
          href="/help"
          aria-label="Help and support"
          onClick={clearPreview}
          className="group flex w-full flex-col items-center gap-1 rounded-xl px-0.5 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="grid size-8 place-items-center rounded-[10px] text-white/70 transition-colors group-hover:bg-white/10 group-hover:text-white">
            <LifeBuoy className="size-[18px]" strokeWidth={1.9} />
          </span>
          <span className="w-full text-center text-[9px] font-medium leading-[11px] tracking-[-0.02em] text-white/65">Help</span>
        </Link>
        <Link
          href="/dashboard/settings"
          aria-label={userName || companyName || "Account"}
          title={userName || companyName || "Account"}
          onClick={clearPreview}
          className="mt-1 grid size-8 place-items-center rounded-full bg-white/15 text-[11px] font-semibold text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          {initials(userName, userEmail)}
        </Link>
      </div>
    </aside>
  )
}
