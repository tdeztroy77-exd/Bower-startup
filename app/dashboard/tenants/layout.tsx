"use client"

import type React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ContactRound, House, Users, UserRoundPlus, ClipboardList, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

const items = [
  { label: "Directory", href: "/dashboard/tenants", icon: Users },
  { label: "Applications", href: "/dashboard/tenants/applications", icon: ClipboardList },
  { label: "Households & occupants", href: "/dashboard/tenants/households", icon: House },
  { label: "Add tenant", href: "/dashboard/tenants/new", icon: UserRoundPlus },
]

export default function TenantsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const tenantMatch = pathname.match(/^\/dashboard\/tenants\/([^/]+)/)
  const tenantId = tenantMatch?.[1] && !["new", "households", "applications"].includes(tenantMatch[1])
    ? tenantMatch[1]
    : null

  const contextualItems = tenantId
    ? [
        { label: "Tenant overview", href: `/dashboard/tenants/${tenantId}`, icon: ContactRound },
        { label: "Personal details", href: `/dashboard/tenants/${tenantId}/personal`, icon: Users },
        { label: "Household & occupants", href: `/dashboard/tenants/${tenantId}/household`, icon: House },
      ]
    : []

  return (
    <div className="min-w-0 space-y-4">
      <nav
        aria-label="Tenant sections"
        className="sticky top-[3.25rem] z-20 flex items-center gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-card/95 p-1.5 shadow-[0_1px_2px_rgba(12,20,17,0.04)] supports-[backdrop-filter]:bg-card/85"
      >
        <span className="hidden shrink-0 items-center gap-2 pl-2.5 pr-3 text-[12px] font-semibold text-foreground sm:inline-flex">
          <span className="grid size-6 place-items-center rounded-lg bg-[#0a0a0a] text-white">
            <Users className="size-3.5" strokeWidth={2} />
          </span>
          Tenants
        </span>
        <span className="hidden h-5 w-px shrink-0 bg-border sm:block" aria-hidden="true" />
        {items.map((item) => {
          const active = item.href === "/dashboard/tenants"
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(item.href + "/") || (item.href === "/dashboard/tenants/applications" && false)
          const Icon = item.icon
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-8 shrink-0 items-center gap-2 rounded-xl px-3 py-1.5 text-[12px] font-medium transition-colors",
                active
                  ? "bg-[#0a0a0a] text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0" strokeWidth={1.9} />
              <span className="whitespace-nowrap">{item.label}</span>
            </Link>
          )
        })}
      </nav>

      {contextualItems.length > 0 ? (
        <nav
          aria-label="Tenant workspace"
          className="flex items-center gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-card px-2 py-1.5"
        >
          <span className="inline-flex shrink-0 items-center gap-1 pl-1.5 pr-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <ChevronRight className="size-3" /> This tenant
          </span>
          {contextualItems.map((item) => {
            const active = pathname === item.href
            const Icon = item.icon
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-8 shrink-0 items-center gap-2 rounded-xl px-3 py-1.5 text-[12px] font-medium transition-colors",
                  active ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <Icon className="size-3.5 shrink-0" strokeWidth={1.9} />
                <span className="whitespace-nowrap">{item.label}</span>
              </Link>
            )
          })}
        </nav>
      ) : null}

      <section className="min-w-0">{children}</section>
    </div>
  )
}
