"use client"

import type React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ContactRound, House, Users, UserRoundPlus, ClipboardList, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

const items = [
  { label: "Tenant directory", href: "/dashboard/tenants", icon: Users },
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
    <div className="grid min-w-0 gap-5 xl:grid-cols-[218px_minmax(0,1fr)]">
      <aside className="min-w-0">
        <div className="sticky top-[5.5rem] border-y border-border/70 py-3 xl:border-y-0 xl:border-r xl:pr-4">
          <div className="mb-3 px-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Tenants</p>
            <p className="mt-1 text-xs text-muted-foreground">People and occupancy</p>
          </div>
          <nav aria-label="Tenant navigation" className="flex gap-1 overflow-x-auto xl:flex-col">
            {items.map((item) => {
              const active = item.href === "/dashboard/tenants"
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(item.href + "/")
              const Icon = item.icon
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 py-2 text-[12px] font-medium transition-colors",
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className="size-4 shrink-0" strokeWidth={1.8} />
                  <span className="whitespace-nowrap">{item.label}</span>
                </Link>
              )
            })}
          </nav>
          {contextualItems.length > 0 ? (
            <div className="mt-5 border-t border-border/70 pt-4">
              <div className="mb-2 flex items-center gap-1 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                <ChevronRight className="size-3" /> Tenant workspace
              </div>
              <nav className="flex gap-1 overflow-x-auto xl:flex-col">
                {contextualItems.map((item) => {
                  const active = pathname === item.href
                  const Icon = item.icon
                  return (
                    <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
                      className={cn("flex min-h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 py-2 text-[12px] font-medium transition-colors",
                        active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                      <Icon className="size-4 shrink-0" strokeWidth={1.8} />
                      <span className="whitespace-nowrap">{item.label}</span>
                    </Link>
                  )
                })}
              </nav>
            </div>
          ) : null}
        </div>
      </aside>
      <section className="min-w-0">{children}</section>
    </div>
  )
}
