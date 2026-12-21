"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  BarChart3,
  ChevronsRight,
  Building2,
  DollarSign,
  FileText,
  Home,
  LifeBuoy,
  Settings,
  Sliders,
  TrendingUp,
  Users,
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
 * The panel is locked to the viewport height and never scrolls. The main list
 * spreads its items evenly, and each item's padding shrinks on shorter screens
 * with clamp(), so every item stays visible on a laptop.
 *
 * When the sidebar is collapsed, the chevron at the top pulls it back out and
 * pins it open. Hovering or focusing a rail item also previews that section's
 * menu, so a person can look through Finances or Settings without leaving the
 * page they are on.
 */

const railItems = [
  { name: "Home", href: "/dashboard", icon: Home, group: "Portfolio", previewTitle: "Home" },
  { name: "Properties", href: "/dashboard/properties", icon: Building2, group: "Portfolio", previewTitle: "Properties" },
  { name: "Finances", href: "/dashboard/finances", icon: DollarSign, group: "Money", previewTitle: "Finances" },
  { name: "DOCS", href: "/dashboard/documents", icon: FileText, group: "Operations", previewTitle: "Documents" },
  { name: "Reports", href: "/dashboard/reports", icon: TrendingUp, group: "Operations", previewTitle: "Reports" },
  { name: "Teams", href: "/dashboard/company", icon: Users, group: "Operations", previewTitle: "Teams" },
  { name: "Settings", href: "/dashboard/settings", icon: Sliders, group: "Settings", previewTitle: "All settings" },
]

const itemClass =
  "group flex w-full shrink flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-[clamp(4px,1.2vh,9px)] transition-[background-color,scale] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:scale-[0.97]"

const tileClass = "grid size-8 shrink-0 place-items-center rounded-[10px] transition-colors duration-150 ease-out"

const labelClass = "w-full text-center text-[10px] leading-[11px] tracking-[-0.02em]"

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
  avatarUrl,
}: {
  userName?: string | null
  userEmail?: string
  companyName?: string | null
  avatarUrl?: string | null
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
      className="fixed bottom-3 left-2 top-14 z-40 hidden max-h-[calc(100dvh-68px)] w-[72px] flex-col items-center justify-between overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-[var(--brand-ink)] via-[color-mix(in_srgb,var(--primary)_15%,var(--brand-ink))] to-[var(--brand-ink)] px-1.5 py-2 text-white shadow-[0_10px_30px_-18px_color-mix(in_srgb,var(--primary)_40%,transparent)] md:flex"
    >
      {collapsed ? (
        <div className="flex w-full shrink-0 flex-col items-center">
          <button
            type="button"
            onClick={expand}
            aria-label="Pin sidebar open"
            title="Open sidebar"
            className="grid size-8 shrink-0 place-items-center rounded-[10px] text-white/70 transition-[color,background-color,scale] duration-150 ease-out hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:scale-[0.96]"
          >
            <ChevronsRight className="size-[18px]" strokeWidth={2} />
          </button>
          <span aria-hidden="true" className="my-1 h-px w-6 shrink-0 bg-white/15" />
        </div>
      ) : null}

      <nav
        aria-label="Primary sections"
        className="flex w-full min-h-0 flex-1 flex-col items-center justify-evenly gap-0"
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
              className={itemClass}
            >
              <span
                className={cn(
                  tileClass,
                  active
                    ? "bg-gradient-to-br from-[var(--primary-light)] to-[var(--gradient-2)] text-white shadow-lg"
                    : "text-white/70 group-hover:bg-white/10 group-hover:text-white",
                )}
              >
                <item.icon className="size-[18px]" strokeWidth={1.9} />
              </span>
              <span
                className={cn(
                  labelClass,
                  "transition-colors duration-150",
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

      <div className="flex w-full shrink-0 flex-col items-center gap-0.5 pt-1">
        <span aria-hidden="true" className="mb-0.5 h-px w-6 shrink-0 bg-white/15" />
        <Link
          href="/help"
          aria-label="Help and support"
          onClick={clearPreview}
          className={itemClass}
        >
          <span className={cn(tileClass, "text-white/70 group-hover:bg-white/10 group-hover:text-white")}>
            <LifeBuoy className="size-[18px]" strokeWidth={1.9} />
          </span>
          <span className={cn(labelClass, "font-medium text-white/65 group-hover:text-white/90")}>Help</span>
        </Link>
        <Link
          href="/dashboard/settings"
          aria-label={userName || companyName || "Account"}
          title={userName || companyName || "Account"}
          onClick={clearPreview}
          className="mb-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-white/15 text-[11px] font-semibold text-white transition-[background-color,scale] duration-150 ease-out hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:scale-[0.96]"
        >
          {initials(userName, userEmail)}
        </Link>
      </div>
    </aside>
  )
}
