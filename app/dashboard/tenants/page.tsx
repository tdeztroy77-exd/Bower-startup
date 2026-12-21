"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, Building2, Plus, Search, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { StatusPill, statusTone } from "@/components/dashboard/status-pill"
import { SearchInput } from "@/components/search-input"
import { formatDate, formatKenyaCurrency, tenantName } from "@/lib/utils"
import { cn } from "@/lib/utils"

type TenantStatus = "all" | "active" | "pending" | "inactive" | "archived"
const filters: { label: string; value: TenantStatus }[] = [
  { label: "All people", value: "all" },
  { label: "Active", value: "active" },
  { label: "Pending", value: "pending" },
  { label: "Former", value: "inactive" },
  { label: "Archived", value: "archived" },
]

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return "?"
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase() || "").join("") || "?"
}

export default function TenantsPage() {
  const [tenants, setTenants] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState<TenantStatus>("all")
  const [archiveSavingId, setArchiveSavingId] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const fetchTenants = async () => {
      try {
        const response = await fetch("/api/tenants", { cache: "no-store" })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || "Failed to load tenants")
        if (active) setTenants(Array.isArray(data) ? data : [])
      } catch (err: any) {
        if (active) setError(err.message || "Failed to load tenants")
      } finally {
        if (active) setLoading(false)
      }
    }
    void fetchTenants()
    return () => { active = false }
  }, [])

  const setTenantArchived = async (tenantId: string, archived: boolean) => {
    setArchiveSavingId(tenantId)
    setError(null)
    try {
      const response = await fetch(`/api/tenants/${tenantId}`, {
        method: archived ? "DELETE" : "PUT",
        headers: { "Content-Type": "application/json" },
        ...(archived ? {} : { body: JSON.stringify({ archived_at: null }) }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Could not update tenant archive status")
      setTenants(current => current.map(tenant =>
        tenant.id === tenantId ? { ...tenant, archived_at: result.archived_at ?? null } : tenant
      ))
    } catch (err: any) {
      setError(err.message || "Could not update tenant archive status")
    } finally {
      setArchiveSavingId(null)
    }
  }

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return tenants.filter((tenant) => {
      const name = tenantName(tenant).toLowerCase()
      const matchesStatus = status === "all"
        || (status === "archived" ? Boolean(tenant.archived_at) : !tenant.archived_at && tenant.status === status)
      const matchesQuery = !term || [
        name, tenant.id, tenant.email, tenant.phone, tenant.properties?.name,
        tenant.property_units?.unit_code, tenant.property_units?.name,
      ].some((value) => String(value || "").toLowerCase().includes(term))
      return matchesStatus && matchesQuery
    })
  }, [tenants, query, status])

  const total = tenants.length
  const activeCount = tenants.filter((t) => !t.archived_at && t.status === "active").length
  const pendingCount = tenants.filter((t) => !t.archived_at && t.status === "pending").length
  const archivedCount = tenants.filter((t) => Boolean(t.archived_at)).length

  const statusCount = (value: TenantStatus) =>
    value === "all"
      ? tenants.length
      : value === "archived"
        ? archivedCount
        : tenants.filter((t) => !t.archived_at && t.status === value).length

  return (
    <div className="dashboard-page-enter space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[34px]">Tenants</h1>
        <Button asChild size="sm" className="rounded-lg">
          <Link href="/dashboard/tenants/new">
            <Plus className="mr-1.5 size-4" /> Add tenant
          </Link>
        </Button>
      </div>

      <dl className="grid grid-cols-2 gap-px border-b border-border/60 sm:grid-cols-4">
        {[
          { label: "Total", value: total },
          { label: "Active", value: activeCount },
          { label: "Pending", value: pendingCount },
          { label: "Archived", value: archivedCount },
        ].map((metric) => (
          <div key={metric.label} className="bg-transparent px-4 py-3.5">
            <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{metric.label}</dt>
            <dd className="mt-1.5 text-[20px] font-semibold leading-none tabular text-foreground">{loading ? "â€”" : metric.value}</dd>
          </div>
        ))}
      </dl>

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 border-b border-border/60 bg-transparent px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter tenants by status">
          {filters.map((filter) => {
            const active = status === filter.value
            return (
              <button
                key={filter.value}
                type="button"
                aria-pressed={active}
                onClick={() => setStatus(filter.value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {filter.label}
                <span className={cn("tabular-nums", active ? "text-white/60" : "text-muted-foreground/70")}>{statusCount(filter.value)}</span>
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-3">
          <SearchInput value={query} onChange={setQuery} placeholder="Search people, contact, property or unitâ€¦" className="w-full sm:w-[310px]" />
          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{filtered.length} shown</span>
        </div>
      </div>

      {loading ? (
        <ul className="divide-y divide-border/60">
          {Array.from({ length: 6 }).map((_, index) => (
            <li key={index} className="flex items-center gap-3 px-3 py-2.5">
              <div className="h-8 w-1 shrink-0 animate-pulse rounded-full bg-muted" />
              <div className="size-9 shrink-0 animate-pulse rounded-full bg-muted" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3 w-1/3 animate-pulse rounded-full bg-muted" />
                <div className="h-2.5 w-1/4 animate-pulse rounded-full bg-muted/70" />
              </div>
              <div className="hidden h-8 w-20 animate-pulse rounded-lg bg-muted sm:block" />
            </li>
          ))}
        </ul>
      ) : filtered.length === 0 ? (
        <div className="border-b border-dashed border-border/60 bg-transparent px-6 py-12 text-center">
          <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground">
            {tenants.length === 0 ? <Users className="size-5" strokeWidth={1.8} /> : <Search className="size-5" strokeWidth={1.8} />}
          </span>
          <p className="mt-3 text-sm font-semibold text-foreground">
            {tenants.length === 0 ? "No tenants on record" : "No matching people"}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] leading-5 text-muted-foreground">
            {tenants.length === 0
              ? "Add a tenant to begin building your people directory."
              : "Try another word, or clear the status filter."}
          </p>
          {tenants.length === 0 ? (
            <Button asChild size="sm" className="mt-4 rounded-lg">
              <Link href="/dashboard/tenants/new"><Plus className="mr-1.5 size-4" />Add your first tenant</Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="mt-4 rounded-lg bg-transparent" onClick={() => { setQuery(""); setStatus("all") }}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-border/60">
          {filtered.map((tenant) => {
            const name = tenantName(tenant)
            const unit = tenant.property_units?.unit_code
            const rent = tenant.monthly_rent
            const hasEmail = Boolean(tenant.email)
            return (
              <li
                key={tenant.id}
                className="group flex flex-col gap-2 px-3 py-3 transition-colors hover:bg-secondary/40 sm:flex-row sm:items-center sm:gap-4"
              >
                <span
                  className={cn(
                    "h-8 w-1 shrink-0 rounded-full",
                    tenant.archived_at ? "bg-muted" : tenant.status === "active" ? "bg-success" : tenant.status === "pending" ? "bg-warning" : "bg-border",
                  )}
                  aria-hidden="true"
                />
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-semibold text-white">
                  {initials(name)}
                </span>
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/dashboard/tenants/${tenant.id}`}
                    className="block truncate text-[13px] font-semibold text-foreground hover:underline hover:underline-offset-4"
                  >
                    {name}
                  </Link>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {tenant.properties?.name || "Not assigned"}
                    {unit ? ` · Unit ${unit}` : ""}
                  </p>
                </div>
                <div className="hidden shrink-0 text-right sm:block">
                  <p className="text-[13px] font-semibold tabular text-foreground">
                    {rent != null && rent !== "" ? formatKenyaCurrency(Number(rent)) : "—"}
                  </p>
                  <p className="text-[10.5px] text-muted-foreground">monthly rent</p>
                </div>
                <div className="hidden shrink-0 sm:block">
                  {tenant.signature_status === "signed" ? (
                    <StatusPill tone="success" dot>signed</StatusPill>
                  ) : tenant.signature_status === "viewed" ? (
                    <StatusPill tone="warning" dot>viewed</StatusPill>
                  ) : (
                    <StatusPill tone="neutral" dot>unsigned</StatusPill>
                  )}
                </div>
                <StatusPill tone={statusTone(tenant.archived_at ? "archived" : tenant.status)} dot className="shrink-0">
                  {tenant.archived_at ? "archived" : tenant.status || "unknown"}
                </StatusPill>
                <div className="flex shrink-0 items-center gap-1">
                  {tenant.archived_at ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                      disabled={archiveSavingId === tenant.id}
                      onClick={() => void setTenantArchived(tenant.id, false)}
                    >
                      {archiveSavingId === tenant.id ? "Saving…" : "Restore"}
                    </Button>
                  ) : tenant.status === "inactive" ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                      disabled={archiveSavingId === tenant.id}
                      onClick={() => void setTenantArchived(tenant.id, true)}
                    >
                      {archiveSavingId === tenant.id ? "Saving…" : "Archive"}
                    </Button>
                  ) : null}
                  <Button asChild variant="outline" size="sm" className="h-7 rounded-lg bg-transparent px-2 text-xs">
                    <Link href={`/dashboard/tenants/${tenant.id}`}>
                      Open <ArrowUpRight className="ml-1 size-3" />
                    </Link>
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
