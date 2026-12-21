"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Search, CornerDownLeft, Building2, Users } from "lucide-react"
import {
  BarChart3, ClipboardList, Contact, CreditCard, FileStack, FileText,
  GitMerge, LayoutDashboard, Map, Settings, ShieldAlert, Smartphone, StickyNote, Wallet, Wrench,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { tenantName } from "@/lib/utils"

const destinations = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard, group: "Workspace", color: "text-primary" },
  { name: "Properties", href: "/dashboard/properties", icon: Building2, group: "Workspace", color: "text-primary" },
  { name: "Property map", href: "/dashboard/properties/map", icon: Map, group: "Workspace", color: "text-primary" },
  { name: "Tenants", href: "/dashboard/tenants", icon: Users, group: "Workspace", color: "text-primary" },
  { name: "Contacts", href: "/dashboard/contacts", icon: Contact, group: "Workspace", color: "text-primary" },
  { name: "Finances", href: "/dashboard/finances", icon: Wallet, group: "Money", color: "text-success" },
  { name: "Record a payment", href: "/dashboard/finances/payments/new", icon: Wallet, group: "Money", color: "text-success" },
  { name: "Add an expense", href: "/dashboard/finances/expenses/new", icon: Wallet, group: "Money", color: "text-success" },
  { name: "Paybill", href: "/dashboard/paybill", icon: Smartphone, group: "Money", color: "text-success" },
  { name: "Reconciliation", href: "/dashboard/reconciliation", icon: GitMerge, group: "Money", color: "text-success" },
  { name: "Billing & plan", href: "/dashboard/billing", icon: CreditCard, group: "Money", color: "text-success" },
  { name: "Maintenance", href: "/dashboard/maintenance", icon: Wrench, group: "Operations", color: "text-warning" },
  { name: "Quotations", href: "/dashboard/quotations", icon: ClipboardList, group: "Operations", color: "text-warning" },
  { name: "Damages", href: "/dashboard/damages", icon: ShieldAlert, group: "Operations", color: "text-warning" },
  { name: "Documents", href: "/dashboard/documents", icon: FileText, group: "Operations", color: "text-warning" },
  { name: "Notes", href: "/dashboard/notes", icon: StickyNote, group: "Operations", color: "text-warning" },
  { name: "Templates", href: "/dashboard/templates", icon: FileStack, group: "Operations", color: "text-warning" },
  { name: "Reports", href: "/dashboard/reports", icon: BarChart3, group: "Operations", color: "text-warning" },
  { name: "Teams", href: "/dashboard/company", icon: Users, group: "Operations", color: "text-warning" },
  { name: "Settings", href: "/dashboard/settings", icon: Settings, group: "Operations", color: "text-warning" },
]

type SearchResult = {
  id: string
  name: string
  href: string
  icon: any
  group: string
  color: string
  meta?: string
}

export function CommandSearch() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const [properties, setProperties] = useState<any[]>([])
  const [tenants, setTenants] = useState<any[]>([])
  const [loaded, setLoaded] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()

  useEffect(() => {
    if (!open || loaded) return
    let cancelled = false
    Promise.all([
      fetch("/api/properties", { cache: "no-store" }).then((r) => r.json()).catch(() => []),
      fetch("/api/tenants", { cache: "no-store" }).then((r) => r.json()).catch(() => []),
    ]).then(([ps, ts]) => {
      if (cancelled) return
      setProperties(Array.isArray(ps) ? ps : [])
      setTenants(Array.isArray(ts) ? ts : [])
      setLoaded(true)
    })
    return () => { cancelled = true }
  }, [open, loaded])

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase()
    const out: SearchResult[] = []
    if (!q) {
      destinations.slice(0, 6).forEach((d) =>
        out.push({ id: d.href, name: d.name, href: d.href, icon: d.icon, group: d.group, color: d.color }),
      )
      return out
    }
    destinations.forEach((d) => {
      if (d.name.toLowerCase().includes(q) || d.group.toLowerCase().includes(q)) {
        out.push({ id: d.href, name: d.name, href: d.href, icon: d.icon, group: d.group, color: d.color })
      }
    })
    properties.forEach((p) => {
      const name = p.name || p.address || "Property"
      if (
        name.toLowerCase().includes(q) ||
        (p.address || "").toLowerCase().includes(q) ||
        (p.city || "").toLowerCase().includes(q) ||
        (p.type || p.property_type || "").toLowerCase().includes(q)
      ) {
        out.push({
          id: `prop-${p.id}`,
          name,
          href: `/dashboard/properties/${p.id}`,
          icon: Building2,
          group: "Property",
          color: "text-primary",
          meta: p.address || p.city || "",
        })
      }
    })
    tenants.forEach((t) => {
      const name = tenantName(t)
      if (
        name.toLowerCase().includes(q) ||
        (t.email || "").toLowerCase().includes(q) ||
        (t.phone || "").toLowerCase().includes(q) ||
        (t.properties?.name || "").toLowerCase().includes(q)
      ) {
        out.push({
          id: `tenant-${t.id}`,
          name,
          href: `/dashboard/tenants/${t.id}`,
          icon: Users,
          group: "Tenant",
          color: "text-success",
          meta: t.properties?.name || t.email || "",
        })
      }
    })
    return out.slice(0, 12)
  }, [query, properties, tenants])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setOpen((prev) => !prev)
      }
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  useEffect(() => {
    if (!open) return
    setQuery("")
    setActive(0)
    const t = setTimeout(() => inputRef.current?.focus(), 30)
    return () => clearTimeout(t)
  }, [open])

  const go = (href: string) => {
    setOpen(false)
    router.push(href)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex h-8 w-full max-w-[440px] items-center gap-2 rounded-full border border-border/70 bg-background px-3 text-left text-[12.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
      >
        <Search className="size-3.5 shrink-0" strokeWidth={2} />
        <span className="truncate">Search properties, tenants, pages…</span>
        <kbd className="ml-auto hidden shrink-0 rounded-md border border-border bg-muted/50 px-1.5 py-0.5 font-sans text-[10px] font-medium text-muted-foreground sm:block">
          Ctrl K
        </kbd>
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-foreground/20 px-4 pt-[10vh] backdrop-blur-sm">
          <div
            className="absolute inset-0"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-label="Search"
            className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-popover shadow-[0_24px_60px_-20px_rgba(0,0,0,0.35)]"
          >
            <div className="flex items-center gap-2.5 border-b border-border px-4">
              <Search className="size-4 text-primary" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setActive(0)
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault()
                    setActive((i) => Math.min(i + 1, results.length - 1))
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault()
                    setActive((i) => Math.max(i - 1, 0))
                  }
                  if (e.key === "Enter" && results[active]) go(results[active].href)
                }}
                placeholder="Search properties, tenants, pages…"
                className="h-12 w-full border-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70 focus-visible:ring-0"
              />
              <kbd className="rounded-md border border-border bg-muted/60 px-1.5 py-0.5 text-[10px] text-muted-foreground">esc</kbd>
            </div>
            <div className="max-h-[360px] overflow-y-auto p-1.5">
              {results.length === 0 ? (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">No match for “{query}”.</p>
              ) : (
                results.map((item, index) => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActive(index)}
                      onClick={() => go(item.href)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                        index === active ? "bg-primary/10 text-foreground" : "text-foreground hover:bg-muted/60",
                      )}
                    >
                      <Icon className={cn("size-4 shrink-0", item.color)} strokeWidth={1.9} />
                      <span className="flex-1 truncate font-medium">{item.name}</span>
                      {item.meta ? (
                        <span className="truncate text-[11px] text-muted-foreground max-w-[160px]">{item.meta}</span>
                      ) : null}
                      <span className="text-[11px] text-muted-foreground">{item.group}</span>
                      {index === active ? <CornerDownLeft className="size-3.5 text-muted-foreground" /> : null}
                    </button>
                  )
                })
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
