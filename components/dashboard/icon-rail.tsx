"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  BarChart3,
  Briefcase,
  Building2,
  ChevronsRight,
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
 * ClickUp's rail: a curved panel inset from the edge, an icon tile with a
 * small label under it, and account shortcuts pinned to the bottom.
 *
 * When the sidebar is collapsed, the chevron at the top pulls it back out and
 * pins it open. Hovering or focusing a rail item also previews that section's
 * menu, so a person can look through Finances or Settings without leaving the
 * page they are on.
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
    collapsed,
    expand,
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
      className="fixed bottom-2 left-2 top-14 z-40 hidden w-[72px] flex-col items-center rounded-2xl border border-white/10 bg-[var(--brand-ink)] py-2 text-white shadow-[0_10px_30px_-18px_rgba(0,0,0,0.7)] md:flex"
    >
      {collapsed ? (
        <>
          <button
            type="button"
            onClick={expand}
            aria-label="Pin sidebar open"
            title="Open sidebar"
            className="grid size-9 shrink-0 place-items-center rounded-xl text-white/70 transition-[color,background-color,scale] duration-150 ease-out hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:scale-[0.96]"
          >
            <ChevronsRight className="size-[18px]" strokeWidth={2} />
          </button>
          <span aria-hidden="true" className="my-1.5 h-px w-6 shrink-0 bg-white/15" />
        </>
      ) : null}

      <nav
        aria-label="Primary sections"
        className="flex w-full min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto px-1.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {railItems.map((item) => {
          const active = collapsed && preview ? preview.key === item.href : isActive(pathname, item.href)
          const previewing = collapsed && preview?.key === item.href
          const showPreview = () => {
            if (collapsed) {
              openPreview({ key: item.href, group: item.group, title: item.previewTitle })
            }
          }
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              aria-describedby={previewing ? "rail-preview-status" : undefined}
              onMouseEnter={showPreview}
              onFocus={showPreview}
              onBlur={schedulePreviewClose}
              onClick={clearPreview}
              className="group flex w-full flex-col items-center gap-1 rounded-xl px-0.5 py-1.5 transition-[background-color,scale] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:scale-[0.97]"
            >
              <span
                className={cn(
                  "grid size-9 place-items-center rounded-[11px] transition-colors duration-150 ease-out",
                  active
                    ? "bg-white text-[var(--brand-ink)]"
                    : "text-white/70 group-hover:bg-white/10 group-hover:text-white",
                )}
              >
                <item.icon className="size-[18px]" strokeWidth={1.9} />
              </span>
              <span
                className={cn(
                  "w-full text-center text-[10px] leading-[13px] tracking-[-0.02em] transition-colors duration-150",
                  active ? "font-semibold text-white" : "font-medium text-white/65 group-hover:text-white/90",
                )}
              >
                {item.name}
              </span>
            </Link>
          )
        })}
      </nav>

      <span id="rail-preview-status" className="sr-only" aria-live="polite">
        {collapsed && preview ? `Showing ${preview.title} menu` : ""}
      </span>

      <div className="flex w-full shrink-0 flex-col items-center gap-0.5 px-1.5 pt-1">
        <span aria-hidden="true" className="mb-1 h-px w-6 bg-white/15" />
        <Link
          href="/help"
          aria-label="Help and support"
          onClick={clearPreview}
          className="group flex w-full flex-col items-center gap-1 rounded-xl px-0.5 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <span className="grid size-9 place-items-center rounded-[11px] text-white/70 transition-colors duration-150 group-hover:bg-white/10 group-hover:text-white">
            <LifeBuoy className="size-[18px]" strokeWidth={1.9} />
          </span>
          <span className="w-full text-center text-[10px] font-medium leading-[13px] tracking-[-0.02em] text-white/65">
            Help
          </span>
        </Link>
        <Link
          href="/dashboard/settings"
          aria-label={userName || companyName || "Account"}
          title={userName || companyName || "Account"}
          onClick={clearPreview}
          className="mb-1 grid size-8 place-items-center rounded-full bg-white/15 text-[11px] font-semibold text-white transition-[background-color,scale] duration-150 ease-out hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:scale-[0.96]"
        >
          {initials(userName, userEmail)}
        </Link>
      </div>
    </aside>
  )
}
