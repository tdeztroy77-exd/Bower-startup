"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Plus, Search, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { StatusPill, statusTone } from "@/components/dashboard/status-pill"
import { SearchInput } from "@/components/search-input"
import { formatDate, formatKenyaCurrency, tenantName } from "@/lib/utils"

type TenantStatus = "all" | "active" | "pending" | "inactive" | "archived"
const filters: { label: string; value: TenantStatus }[] = [
  { label: "All people", value: "all" },
  { label: "Active", value: "active" },
  { label: "Pending", value: "pending" },
  { label: "Former", value: "inactive" },
  { label: "Archived", value: "archived" },
]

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

  return (
    <div className="space-y-5 dashboard-page-enter">
      <PageHeader
        eyebrow="People"
        title="Tenant directory"
        description="People connected to your rental portfolio, their current occupancy and contact details."
        actions={
          <Button asChild size="sm" className="rounded-lg">
            <Link href="/dashboard/tenants/new">
              <Plus className="mr-1 size-4" />
              Add tenant
            </Link>
          </Button>
        }
      />

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/[0.05] px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {/* Summary strip */}
      <section
        aria-label="Tenant summary"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border/70 bg-card shadow-[0_1px_2px_rgba(12,20,17,0.04)] sm:grid-cols-4"
      >
        {[
          { label: "Total", value: total },
          { label: "Active", value: activeCount },
          { label: "Pending", value: pendingCount },
          { label: "Archived", value: archivedCount },
        ].map((metric) => (
          <div key={metric.label} className="bg-card px-4 py-4">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
              {metric.label}
            </p>
            <p className="mt-2 text-[22px] font-semibold leading-none tracking-[-0.03em] tabular text-foreground">
              {loading ? "—" : metric.value}
            </p>
          </div>
        ))}
      </section>

      {/* Filter strip */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter tenants by status">
          {filters.map((filter) => {
            const count = filter.value === "all"
              ? tenants.length
              : filter.value === "archived"
                ? tenants.filter((t) => Boolean(t.archived_at)).length
                : tenants.filter((t) => !t.archived_at && t.status === filter.value).length
            return (
              <button
                key={filter.value}
                type="button"
                aria-pressed={status === filter.value}
                onClick={() => setStatus(filter.value)}
                className={
                  status === filter.value
                    ? "rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary"
                    : "rounded-lg px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                }
              >
                {filter.label}
                <span className="ml-1.5 tabular-nums opacity-70">{count}</span>
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-3">
          <SearchInput value={query} onChange={setQuery} placeholder="Search people, contact, property or unit…" className="w-full sm:w-[310px]" />
          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{filtered.length} results</span>
        </div>
      </div>

      {loading ? (
        <Panel bodyClassName="p-0">
          <div className="divide-y divide-border/60">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="flex items-center gap-4 px-5 py-4">
                <div className="size-10 shrink-0 animate-pulse rounded-xl bg-muted/70" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3 w-1/3 animate-pulse rounded-full bg-muted" />
                  <div className="h-2.5 w-1/4 animate-pulse rounded-full bg-muted/70" />
                </div>
                <div className="h-3 w-16 animate-pulse rounded-full bg-muted" />
              </div>
            ))}
          </div>
        </Panel>
      ) : filtered.length === 0 ? (
        <Panel bodyClassName="p-0">
          <EmptyBlock
            icon={Users}
            title={tenants.length === 0 ? "No tenants on record" : "No matching people"}
            description={tenants.length === 0 ? "Add a tenant to begin building your people directory." : "Try another search or status filter."}
            actionHref={tenants.length === 0 ? "/dashboard/tenants/new" : undefined}
            actionLabel={tenants.length === 0 ? "Add your first tenant" : undefined}
            action={tenants.length > 0 ? (
              <Button variant="outline" size="sm" className="mt-4 rounded-lg bg-card" onClick={() => { setQuery(""); setStatus("all") }}>
                Clear filters
              </Button>
            ) : undefined}
          />
        </Panel>
      ) : (
        <Panel
          title="All tenants"
          description={`${filtered.length} of ${total} ${total === 1 ? "person" : "people"} shown`}
          bodyClassName="p-0"
        >
          <div className="overflow-x-auto">
            <table className="pd-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th className="hidden md:table-cell">Property / unit</th>
                  <th>Status</th>
                  <th className="hidden lg:table-cell">Lease ends</th>
                  <th className="text-right">Monthly rent</th>
                  <th className="hidden text-right sm:table-cell">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((tenant) => {
                  const name = tenantName(tenant)
                  return (
                    <tr key={tenant.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary sm:size-10">
                            <Users className="size-4" strokeWidth={1.9} />
                          </span>
                          <div className="min-w-0">
                            <Link
                              href={`/dashboard/tenants/${tenant.id}`}
                              className="block truncate text-[13.5px] font-medium text-foreground hover:text-primary"
                            >
                              {name}
                            </Link>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {tenant.email || tenant.phone || "No contact details"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden md:table-cell">
                        <p className="text-[13px]">{tenant.properties?.name || "Not assigned"}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {tenant.property_units?.unit_code ? `Unit ${tenant.property_units.unit_code}` : "Property-level record"}
                        </p>
                      </td>
                      <td>
                        <StatusPill tone={statusTone(tenant.archived_at ? "archived" : tenant.status)} dot>
                          {tenant.archived_at ? "archived" : tenant.status || "unknown"}
                        </StatusPill>
                      </td>
                      <td className="hidden lg:table-cell text-xs tabular-nums text-muted-foreground">
                        {formatDate(tenant.lease_end_date)}
                      </td>
                      <td className="text-right">
                        <span className="text-[13.5px] font-semibold tabular text-foreground">
                          {tenant.monthly_rent != null && tenant.monthly_rent !== "" ? formatKenyaCurrency(tenant.monthly_rent) : "—"}
                        </span>
                      </td>
                      <td className="hidden text-right sm:table-cell">
                        <div className="flex items-center justify-end gap-1">
                          <Button asChild variant="ghost" size="sm" className="h-8 rounded-lg text-xs text-muted-foreground hover:text-primary">
                            <Link href={`/dashboard/tenants/${tenant.id}`}>Open</Link>
                          </Button>
                          {tenant.archived_at ? (
                            <Button type="button" variant="ghost" size="sm" className="h-8 rounded-lg text-xs text-muted-foreground hover:text-primary" disabled={archiveSavingId === tenant.id} onClick={() => void setTenantArchived(tenant.id, false)}>
                              {archiveSavingId === tenant.id ? "Saving…" : "Restore"}
                            </Button>
                          ) : tenant.status === "inactive" ? (
                            <Button type="button" variant="ghost" size="sm" className="h-8 rounded-lg text-xs text-muted-foreground hover:text-primary" disabled={archiveSavingId === tenant.id} onClick={() => void setTenantArchived(tenant.id, true)}>
                              {archiveSavingId === tenant.id ? "Saving…" : "Archive"}
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  )
}