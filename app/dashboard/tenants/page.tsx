"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Plus, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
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

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="People"
        title="Tenant directory"
        description="People connected to your rental portfolio, their current occupancy and contact details."
        actions={<Button asChild size="sm"><Link href="/dashboard/tenants/new"><Plus className="mr-1 size-4"/>Add tenant</Link></Button>}
      />

      {error ? <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div> : null}

      <div className="flex flex-col gap-3 border-y border-border/70 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter tenants by status">
          {filters.map((filter) => (
            <button key={filter.value} type="button" aria-pressed={status === filter.value}
              onClick={() => setStatus(filter.value)}
              className={status === filter.value
                ? "rounded-md bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary"
                : "rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"}>
              {filter.label}
              <span className="ml-1.5 tabular-nums opacity-70">
                {filter.value === "all" ? tenants.length : filter.value === "archived" ? tenants.filter((t) => Boolean(t.archived_at)).length : tenants.filter((t) => !t.archived_at && t.status === filter.value).length}
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <SearchInput value={query} onChange={setQuery} placeholder="Search people, contact, property or unit…" className="w-full sm:w-[310px]"/>
          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{filtered.length} results</span>
        </div>
      </div>

      {loading ? (
        <p role="status" aria-live="polite" className="py-8 text-sm text-muted-foreground">Loading people…</p>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center border-y border-border/70 py-16 text-center">
          <Users className="mb-3 size-6 text-muted-foreground"/>
          <p className="text-sm font-semibold">{tenants.length === 0 ? "No tenants on record" : "No matching people"}</p>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">{tenants.length === 0 ? "Add a tenant to begin building your people directory." : "Try another search or status filter."}</p>
          {tenants.length === 0 ? <Button asChild size="sm" className="mt-4"><Link href="/dashboard/tenants/new"><Plus className="mr-1 size-4"/>Add tenant</Link></Button> : <Button variant="ghost" size="sm" className="mt-3" onClick={() => {setQuery("");setStatus("all")}}>Clear filters</Button>}
        </div>
      ) : (
        <div className="overflow-x-auto border-b border-border/70">
          <table className="w-full min-w-[790px] text-left">
            <thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              <th className="px-3 py-3">Person</th><th className="px-3 py-3">Property / unit</th><th className="px-3 py-3">Tenancy</th><th className="px-3 py-3">Lease ends</th><th className="px-3 py-3 text-right">Monthly rent</th><th className="px-3 py-3 text-right">Actions</th>
            </tr></thead>
            <tbody>
              {filtered.map((tenant) => {
                const name = tenantName(tenant)
                return <tr key={tenant.id} className="border-b border-border/50 last:border-0 transition-colors hover:bg-muted/30">
                  <td className="px-3 py-3.5">
                    <Link href={`/dashboard/tenants/${tenant.id}`} className="font-medium text-[13px] text-foreground hover:text-primary">{name}</Link>
                    <p className="mt-0.5 text-xs text-muted-foreground">{tenant.email || tenant.phone || "No contact details"}</p>
                  </td>
                  <td className="px-3 py-3.5"><p className="text-[13px]">{tenant.properties?.name || "Not assigned"}</p><p className="mt-0.5 text-xs text-muted-foreground">{tenant.property_units?.unit_code ? `Unit ${tenant.property_units.unit_code}` : "Property-level record"}</p></td>
                  <td className="px-3 py-3.5"><StatusPill tone={statusTone(tenant.archived_at ? "archived" : tenant.status)} dot>{tenant.archived_at ? "archived" : tenant.status || "unknown"}</StatusPill></td>
                  <td className="px-3 py-3.5 text-xs tabular-nums text-muted-foreground">{formatDate(tenant.lease_end_date)}</td>
                  <td className="px-3 py-3.5 text-right text-[13px] font-medium tabular-nums">{tenant.monthly_rent != null && tenant.monthly_rent !== "" ? formatKenyaCurrency(tenant.monthly_rent) : "—"}</td>
                  <td className="px-3 py-3.5 text-right">
                    <div className="flex justify-end gap-1">
                      <Button asChild variant="ghost" size="sm" className="h-8 px-2 text-xs"><Link href={`/dashboard/tenants/${tenant.id}`}>Open</Link></Button>
                      {tenant.archived_at ? (
                        <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" disabled={archiveSavingId === tenant.id} onClick={() => void setTenantArchived(tenant.id, false)}>{archiveSavingId === tenant.id ? "Saving…" : "Restore"}</Button>
                      ) : tenant.status === "inactive" ? (
                        <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground" disabled={archiveSavingId === tenant.id} onClick={() => void setTenantArchived(tenant.id, true)}>{archiveSavingId === tenant.id ? "Saving…" : "Archive"}</Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
