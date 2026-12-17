"use client"

import type React from "react"
import { useEffect, useState } from "react"
import Link from "next/link"
import { House, Loader2, Plus, Search, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/dashboard/page-header"
import { createClient } from "@/lib/supabase/client"

type Household = { id: string; household_name: string; status: string; property_id: string | null; primary_tenant_id: string | null; created_at: string; properties?: { name: string } | null; household_members?: { id: string; occupancy_status: string }[] }
type HouseholdProperty = { id: string; name: string; company_id: string | null }

export default function HouseholdsPage() {
  const [rows,setRows] = useState<Household[]>([])
  const [properties,setProperties] = useState<{id:string;name:string;company_id:string|null}[]>([])
  const [loading,setLoading] = useState(true)
  const [saving,setSaving] = useState(false)
  const [query,setQuery] = useState("")
  const [name,setName] = useState("")
  const [propertyId,setPropertyId] = useState("none")
  const [error,setError] = useState<string|null>(null)
  const [showCreate,setShowCreate] = useState(false)

  const load = async () => {
    const supabase=createClient()
    const [households,propertyRows]=await Promise.all([
      supabase.from("tenant_households").select("id,household_name,status,property_id,primary_tenant_id,created_at,properties(name),household_members(id,occupancy_status)").order("created_at",{ascending:false}),
      supabase.from("properties").select("id,name,company_id").order("name")
    ])
    if(households.error) setError(households.error.message)
    else setRows((households.data||[]) as Household[])
    if(!propertyRows.error) {
      const availableProperties = (propertyRows.data || []) as HouseholdProperty[]
      const companyIds = [...new Set(availableProperties.map(property => property.company_id).filter((id): id is string => Boolean(id)))]
      const permissions = await Promise.all(companyIds.map(async companyId => {
        const { data: allowed, error: permissionError } = await supabase.rpc("is_company_admin", { p_company_id: companyId })
        return !permissionError && allowed === true ? companyId : null
      }))
      const manageableCompanies = new Set(permissions.filter((id): id is string => Boolean(id)))
      setProperties(availableProperties.filter(property => !property.company_id || manageableCompanies.has(property.company_id)))
    }
    setLoading(false)
  }
  useEffect(()=>{void load()},[])

  const create = async (event:React.FormEvent) => {
    event.preventDefault(); setSaving(true); setError(null)
    const supabase=createClient()
    const {data:{user}}=await supabase.auth.getUser()
    if(!user){setError("Your session has expired. Sign in again.");setSaving(false);return}
    const {error:insertError}=await supabase.from("tenant_households").insert({
      user_id:user.id, property_id:propertyId==="none"?null:propertyId,
      household_name:name.trim(), company_id:properties.find(p=>p.id===propertyId)?.company_id || null, status:"active"
    })
    if(insertError) setError(insertError.message)
    else {setName("");setPropertyId("none");setShowCreate(false);await load()}
    setSaving(false)
  }

  const filtered=rows.filter(r=>r.household_name.toLowerCase().includes(query.toLowerCase()) || r.properties?.name?.toLowerCase().includes(query.toLowerCase()))
  return <div className="space-y-5">
    <PageHeader eyebrow="People" title="Households & occupants" description="Group leaseholders and approved occupants while preserving each person's own identity." actions={<Button size="sm" onClick={()=>setShowCreate(v=>!v)}><Plus className="mr-2 size-4"/>New household</Button>}/>
    {error?<div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div>:null}
    {showCreate?<form onSubmit={create} className="grid gap-4 rounded-lg border border-border/70 bg-card p-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
      <div className="space-y-1.5"><Label htmlFor="household-name">Household name</Label><Input id="household-name" value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Wanjiku household" required/></div>
      <div className="space-y-1.5"><Label>Associated property (optional)</Label><Select value={propertyId} onValueChange={setPropertyId}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="none">Not assigned yet</SelectItem>{properties.map(p=><SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></div>
      <Button type="submit" disabled={saving||!name.trim()}>{saving?<Loader2 className="mr-2 size-4 animate-spin"/>:<Plus className="mr-2 size-4"/>}Create household</Button>
    </form>:null}
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative w-full sm:max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input className="pl-9" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search household or property…"/></div>
      <p className="text-xs text-muted-foreground">{filtered.length} households</p>
    </div>
    <div className="overflow-x-auto border-y border-border/70">
      <table className="w-full min-w-[650px] text-left text-sm">
        <thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-3 py-3">Household</th><th className="px-3 py-3">Property</th><th className="px-3 py-3">Members</th><th className="px-3 py-3">Status</th><th className="px-3 py-3 text-right">Created</th></tr></thead>
        <tbody>
          {loading?<tr><td colSpan={5} role="status" aria-live="polite" className="px-3 py-8 text-center text-xs text-muted-foreground">Loading households…</td></tr>
          :filtered.length===0?<tr><td colSpan={5} className="px-3 py-12 text-center"><House className="mx-auto mb-2 size-5 text-muted-foreground"/><p className="font-medium">No households found</p><p className="mt-1 text-xs text-muted-foreground">Create a household to begin organising leaseholders and occupants.</p></td></tr>
          :filtered.map(row=><tr key={row.id} className="border-b border-border/50 last:border-0 hover:bg-muted/30">
            <td className="px-3 py-3"><Link className="font-medium text-foreground hover:text-primary" href={`/dashboard/tenants/households/${row.id}`}>{row.household_name}</Link><p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{row.id.slice(0,8).toUpperCase()}</p></td>
            <td className="px-3 py-3 text-xs text-muted-foreground">{row.properties?.name||"Not assigned"}</td>
            <td className="px-3 py-3 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1.5"><Users className="size-3.5"/>{row.household_members?.length||0}</span></td>
            <td className="px-3 py-3"><span className="text-xs capitalize text-muted-foreground">{row.status}</span></td>
            <td className="px-3 py-3 text-right text-xs tabular-nums text-muted-foreground">{new Date(row.created_at).toLocaleDateString()}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </div>
}
