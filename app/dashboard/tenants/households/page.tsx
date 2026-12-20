"use client"

import type React from "react"
import { useEffect, useState } from "react"
import Link from "next/link"
import { House, Loader2, Plus, Search, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { formatDate } from "@/lib/utils"
import { cn } from "@/lib/utils"

type Household = { id: string; household_name: string; status: string; property_id: string | null; primary_tenant_id: string | null; created_at: string; properties?: { name: string } | null; household_members?: { id: string; occupancy_status: string }[]; member_count?: number }
type HouseholdProperty = { id: string; name: string; company_id: string | null }

export default function HouseholdsPage() {
  const [rows, setRows] = useState<Household[]>([])
  const [properties, setProperties] = useState<{ id: string; name: string; company_id: string | null }[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState("")
  const [name, setName] = useState("")
  const [propertyId, setPropertyId] = useState("none")
  const [error, setError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  const load = async () => {
    try {
      const response = await fetch("/api/tenants/households", { cache: "no-store" })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Failed to load households")
      setRows(Array.isArray(data.households) ? data.households : [])
      setProperties(Array.isArray(data.properties) ? data.properties : [])
    } catch (err: any) {
      setError(err.message || "Failed to load households")
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { void load() }, [])

  const create = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const response = await fetch("/api/tenants/households", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ household_name: name.trim(), property_id: propertyId === "none" ? null : propertyId }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Could not create household")
      setName("")
      setPropertyId("none")
      setShowCreate(false)
      await load()
    } catch (err: any) {
      setError(err.message || "Could not create household")
    } finally {
      setSaving(false)
    }
  }

  const filtered = rows.filter((r) => r.household_name.toLowerCase().includes(query.toLowerCase()) || r.properties?.name?.toLowerCase().includes(query.toLowerCase()))

  return (
    <div className="dashboard-page-enter space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="relative flex flex-col gap-6 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">People</p>
            <h1 className="mt-2 text-[32px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[40px]">Households</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              Group leaseholders and approved occupants while preserving each person's own identity.
            </p>
            <div className="mt-5">
              <Button size="sm" className="rounded-lg bg-white text-[#0a0a0a] hover:bg-white/90" onClick={() => setShowCreate((v) => !v)}>
                <Plus className="mr-1.5 size-4" /> {showCreate ? "Close" : "New household"}
              </Button>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-3 lg:min-w-[360px]">
            {[
              { label: "Households", value: loading ? "—" : rows.length },
              { label: "With property", value: loading ? "—" : rows.filter((r) => r.property_id).length },
              { label: "Unassigned", value: loading ? "—" : rows.filter((r) => !r.property_id).length },
            ].map((metric) => (
              <div key={metric.label} className="bg-[#0a0a0a] px-4 py-3.5">
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/50">{metric.label}</dt>
                <dd className="mt-1.5 text-[20px] font-semibold leading-none tabular text-white">{metric.value}</dd>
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

      {showCreate ? (
        <form onSubmit={create} className="grid gap-4 rounded-2xl border border-border/70 bg-card p-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="household-name">Household name</Label>
            <Input id="household-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Wanjiku household" required />
          </div>
          <div className="space-y-1.5">
            <Label>Associated property (optional)</Label>
            <Select value={propertyId} onValueChange={setPropertyId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not assigned yet</SelectItem>
                {properties.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={saving || !name.trim()}>
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Plus className="mr-2 size-4" />}Create household
          </Button>
        </form>
      ) : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search household or property…" />
        </div>
        <p className="text-xs tabular-nums text-muted-foreground">{filtered.length} households</p>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border/70 bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[650px] text-left text-sm">
            <thead>
              <tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3">Household</th>
                <th className="px-4 py-3">Property</th>
                <th className="px-4 py-3">Members</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Created</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} role="status" aria-live="polite" className="px-4 py-8 text-center text-xs text-muted-foreground">Loading households…</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-12 text-center">
                  <House className="mx-auto mb-2 size-5 text-muted-foreground" />
                  <p className="font-medium">No households found</p>
                  <p className="mt-1 text-xs text-muted-foreground">Create a household to begin organising leaseholders and occupants.</p>
                </td></tr>
              ) : filtered.map((row) => (
                <tr key={row.id} className="border-b border-border/50 last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <Link className="font-medium text-foreground hover:text-primary" href={`/dashboard/tenants/households/${row.id}`}>{row.household_name}</Link>
                    <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{row.id.slice(0, 8).toUpperCase()}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{row.properties?.name || "Not assigned"}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5"><Users className="size-3.5" />{row.member_count ?? row.household_members?.length ?? 0}</span>
                  </td>
                  <td className="px-4 py-3 text-xs capitalize text-muted-foreground">{row.status}</td>
                  <td className="px-4 py-3 text-right text-xs tabular-nums text-muted-foreground">{formatDate(row.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}