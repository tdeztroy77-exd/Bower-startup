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
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-1/2 opacity-[0.07] lg:block">
          <div className="h-full w-full bg-[linear-gradient(to_right,#fff_1px,transparent_1px),linear-gradient(to_bottom,#fff_1px,transparent_1px)] bg-[size:44px_44px]" />
        </div>
        <div className="relative flex flex-col gap-6 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">People</p>
            <h1 className="mt-2 text-[32px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[40px]">Tenants</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              Every person connected to your rental portfolio, their occupancy and how to reach them.
            </p>
            <div className="mt-5">
              <Button asChild size="sm" className="rounded-lg bg-white text-[#0a0a0a] hover:bg-white/90">
                <Link href="/dashboard/tenants/new">
                  <Plus className="mr-1.5 size-4" /> Add tenant
                </Link>
              </Button>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-4 lg:min-w-[420px]">
            {[
              { label: "Total", value: total },
              { label: "Active", value: activeCount },
              { label: "Pending", value: pendingCount },
              { label: "Archived", value: archivedCount },
            ].map((metric) => (
              <div key={metric.label} className="bg-[#0a0a0a] px-4 py-3.5">
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/50">{metric.label}</dt>
                <dd className="mt-1.5 text-[24px] font-semibold leading-none tabular text-white">{loading ? "—" : metric.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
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
                  active ? "bg-[#0a0a0a] text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {filter.label}
                <span className={cn("tabular-nums", active ? "text-white/60" : "text-muted-foreground/70")}>{statusCount(filter.value)}</span>
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-3">
          <SearchInput value={query} onChange={setQuery} placeholder="Search people, contact, property or unit…" className="w-full sm:w-[310px]" />
          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{filtered.length} shown</span>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="rounded-2xl border border-border/70 bg-card p-4">
              <div className="flex items-center gap-3">
                <div className="size-11 shrink-0 animate-pulse rounded-full bg-muted" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3 w-1/2 animate-pulse rounded-full bg-muted" />
                  <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-muted/70" />
                </div>
              </div>
              <div className="mt-4 h-9 animate-pulse rounded-xl bg-muted/60" />
              <div className="mt-4 grid grid-cols-2 gap-4">
                <div className="h-8 animate-pulse rounded-lg bg-muted/60" />
                <div className="h-8 animate-pulse rounded-lg bg-muted/60" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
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
            <Button variant="outline" size="sm" className="mt-4 rounded-lg bg-card" onClick={() => { setQuery(""); setStatus("all") }}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {filtered.map((tenant) => {
            const name = tenantName(tenant)
            const unit = tenant.property_units?.unit_code
            const rent = tenant.monthly_rent
            const hasEmail = Boolean(tenant.email)
            return (
              <article
                key={tenant.id}
                className="group flex flex-col rounded-2xl border border-border/70 bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-lift"
              >
                <div className="flex items-start justify-between gap-3 p-4 pb-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[#0a0a0a] text-[12px] font-semibold tracking-wide text-white">
                      {initials(name)}
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={`/dashboard/tenants/${tenant.id}`}
                        className="block truncate text-[15px] font-semibold tracking-[-0.015em] text-foreground hover:underline hover:underline-offset-4"
                      >
                        {name}
                      </Link>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {tenant.email || tenant.phone || "No contact details"}
                      </p>
                    </div>
                  </div>
                  <StatusPill tone={statusTone(tenant.archived_at ? "archived" : tenant.status)} dot className="shrink-0">
                    {tenant.archived_at ? "archived" : tenant.status || "unknown"}
                  </StatusPill>
                </div>

                <div className="mx-4 flex items-center gap-2 rounded-xl bg-muted/55 px-3 py-2">
                  <Building2 className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.9} />
                  <span className="min-w-0 truncate text-xs font-medium text-foreground">
                    {tenant.properties?.name || "Not assigned"}
                  </span>
                  <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                    {unit ? `Unit ${unit}` : "Property-level"}
                  </span>
                </div>

                <dl className="grid grid-cols-2 gap-4 px-4 py-4">
                  <div className="min-w-0">
                    <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Monthly rent</dt>
                    <dd className="mt-1.5 truncate text-[19px] font-semibold leading-none tracking-[-0.03em] text-foreground tabular">
                      {rent != null && rent !== "" ? formatKenyaCurrency(Number(rent)) : "—"}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Lease ends</dt>
                    <dd className="mt-1.5 truncate text-[13px] font-medium leading-5 text-foreground tabular">
                      {tenant.lease_end_date ? formatDate(tenant.lease_end_date) : "Open-ended"}
                    </dd>
                  </div>
                </dl>

                <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/60 px-4 py-2.5">
                  <span className="truncate text-[11px] text-muted-foreground">
                    {hasEmail && tenant.phone ? tenant.phone : `Ref ${String(tenant.id).slice(0, 8).toUpperCase()}`}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {tenant.archived_at ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground"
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
                        className="h-8 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground"
                        disabled={archiveSavingId === tenant.id}
                        onClick={() => void setTenantArchived(tenant.id, true)}
                      >
                        {archiveSavingId === tenant.id ? "Saving…" : "Archive"}
                      </Button>
                    ) : null}
                    <Button asChild variant="outline" size="sm" className="h-8 rounded-lg bg-card px-2.5 text-xs">
                      <Link href={`/dashboard/tenants/${tenant.id}`}>
                        Open <ArrowUpRight className="ml-1 size-3.5" />
                      </Link>
                    </Button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
