"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowUpRight, House, Users } from "lucide-react"
import { Button } from "@/components/ui/button"

type HouseholdLink = {
  id: string
  household_id: string
  role: string
  occupancy_status: string
  tenant_households?: { id: string; household_name: string; status: string; properties?: { name: string } | null } | null
}
type Household = { id: string; household_name: string; status: string; properties?: { name: string } | null }

export default function TenantHouseholdPage() {
  const params = useParams<{ id: string }>()
  const [households, setHouseholds] = useState<Household[]>([])
  const [memberships, setMemberships] = useState<HouseholdLink[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const response = await fetch(`/api/tenants/${params.id}/household`, { cache: "no-store" })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || "Failed to load household relationships")
        if (!active) return
        setHouseholds(Array.isArray(data.households) ? data.households : [])
        setMemberships(Array.isArray(data.memberships) ? data.memberships : [])
      } catch (err: any) {
        if (active) setError(err.message || "Failed to load household relationships")
      } finally {
        if (active) setLoading(false)
      }
    }
    if (params.id) void load()
    return () => { active = false }
  }, [params.id])

  const associated = new Map<string, Household>()
  households.forEach((household) => associated.set(household.id, household))
  memberships.forEach((member) => {
    if (member.tenant_households) {
      associated.set(member.tenant_households.id, member.tenant_households)
    }
  })
  const rows = [...associated.values()]

  if (loading) return <p role="status" aria-live="polite" className="py-8 text-sm text-muted-foreground">Loading household relationships…</p>

  return (
    <div className="dashboard-page-enter space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="relative flex flex-col gap-4 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">Tenant workspace</p>
            <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[36px]">Household & occupants</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              Households this person leads or belongs to, including their occupancy role.
            </p>
          </div>
          <div>
            <Button asChild size="sm" variant="outline" className="rounded-lg border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white">
              <Link href="/dashboard/tenants/households">All households</Link>
            </Button>
          </div>
        </div>
      </section>

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-border/70 bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead>
              <tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3">Household</th>
                <th className="px-4 py-3">Property</th>
                <th className="px-4 py-3">Relationship</th>
                <th className="px-4 py-3">Status / history</th>
                <th className="px-4 py-3 text-right"> </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center">
                    <House className="mx-auto mb-2 size-5 text-muted-foreground" />
                    <p className="text-sm font-medium">No household linked</p>
                    <p className="mt-1 text-xs text-muted-foreground">This person can remain an independent tenant. Create or link a household only when it is useful.</p>
                    <Button asChild size="sm" variant="outline" className="mt-4">
                      <Link href="/dashboard/tenants/households"><Users className="mr-2 size-4" />Browse households</Link>
                    </Button>
                  </td>
                </tr>
              ) : rows.map((household) => {
                const membership = memberships.find((item) => item.household_id === household.id)
                return (
                  <tr key={household.id} className="border-b border-border/50 last:border-0">
                    <td className="px-4 py-3 font-medium">{household.household_name}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{household.properties?.name || "Not assigned"}</td>
                    <td className="px-4 py-3 text-xs capitalize text-muted-foreground">{membership?.role.replaceAll("_", " ") || "Primary leaseholder"}</td>
                    <td className="px-4 py-3 text-xs capitalize text-muted-foreground">{membership?.occupancy_status === "moved_out" ? "Former member · moved out" : membership?.occupancy_status || household.status}</td>
                    <td className="px-4 py-3 text-right">
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/dashboard/tenants/households/${household.id}`}>Open <ArrowUpRight className="ml-1 size-3.5" /></Link>
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}