"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowUpRight, House, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { createClient } from "@/lib/supabase/client"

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
      const supabase = createClient()
      const [primaryResult, memberResult] = await Promise.all([
        supabase.from("tenant_households").select("id,household_name,status,properties(name)").eq("primary_tenant_id", params.id),
        supabase.from("household_members").select("id,household_id,role,occupancy_status,tenant_households(id,household_name,status,properties(name))").eq("tenant_id", params.id).order("created_at", { ascending: false }),
      ])
      if (!active) return
      if (primaryResult.error) setError(primaryResult.error.message)
      else setHouseholds((primaryResult.data || []) as Household[])
      if (memberResult.error) setError(memberResult.error.message)
      else setMemberships((memberResult.data || []) as HouseholdLink[])
      setLoading(false)
    }
    if (params.id) void load()
    return () => { active = false }
  }, [params.id])

  const associated = new Map<string, Household>()
  households.forEach(household => associated.set(household.id, household))
  memberships.forEach(member => {
    if (member.tenant_households) {
      associated.set(member.tenant_households.id, member.tenant_households)
    }
  })
  const rows = [...associated.values()]

  if (loading) return <p role="status" aria-live="polite" className="py-8 text-sm text-muted-foreground">Loading household relationships…</p>

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Tenant workspace" title="Household & occupants" description="Households this person leads or belongs to, including their occupancy role." actions={<Button asChild size="sm" variant="outline"><Link href="/dashboard/tenants/households">All households</Link></Button>} />
      {error ? <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div> : null}
      <div className="overflow-x-auto border-y border-border/70">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-3 py-3">Household</th><th className="px-3 py-3">Property</th><th className="px-3 py-3">Relationship</th><th className="px-3 py-3">Status / history</th><th className="px-3 py-3 text-right"> </th></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={5} className="px-3 py-12 text-center"><House className="mx-auto mb-2 size-5 text-muted-foreground" /><p className="text-sm font-medium">No household linked</p><p className="mt-1 text-xs text-muted-foreground">This person can remain an independent tenant. Create or link a household only when it is useful.</p><Button asChild size="sm" variant="outline" className="mt-4"><Link href="/dashboard/tenants/households"><Users className="mr-2 size-4" />Browse households</Link></Button></td></tr> :
              rows.map(household => {
                const membership = memberships.find(item => item.household_id === household.id)
                return <tr key={household.id} className="border-b border-border/50 last:border-0">
                  <td className="px-3 py-3 font-medium">{household.household_name}</td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">{household.properties?.name || "Not assigned"}</td>
                  <td className="px-3 py-3 text-xs capitalize text-muted-foreground">{membership?.role.replaceAll("_", " ") || "Primary leaseholder"}</td>
                  <td className="px-3 py-3 text-xs capitalize text-muted-foreground">{membership?.occupancy_status === "moved_out" ? "Former member · moved out" : membership?.occupancy_status || household.status}</td>
                  <td className="px-3 py-3 text-right"><Button asChild size="sm" variant="ghost"><Link href={`/dashboard/tenants/households/${household.id}`}>Open <ArrowUpRight className="ml-1 size-3.5" /></Link></Button></td>
                </tr>
              })
            }
          </tbody>
        </table>
      </div>
    </div>
  )
}
