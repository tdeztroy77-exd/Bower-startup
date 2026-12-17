"use client"

import type React from "react"
import { useEffect, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowLeft, Loader2, Plus, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/dashboard/page-header"
import { createClient } from "@/lib/supabase/client"

type Member = {id:string;tenant_id:string|null;full_name:string;email:string|null;phone:string|null;role:string;relationship:string|null;occupancy_status:string;occupancy_start:string|null;occupancy_end:string|null}
type Household = {id:string;household_name:string;status:string;property_id:string|null;company_id:string|null;properties?:{name:string}|null}
type TenantOption = {id:string;full_name:string;email:string|null;phone:string|null}

export default function HouseholdDetailPage(){
 const params=useParams<{id:string}>()
 const [household,setHousehold]=useState<Household|null>(null)
 const [members,setMembers]=useState<Member[]>([])
 const [tenantOptions,setTenantOptions]=useState<TenantOption[]>([])
 const [existingTenantId,setExistingTenantId]=useState("none")
 const [email,setEmail]=useState("")
 const [phone,setPhone]=useState("")
 const [loading,setLoading]=useState(true)
 const [saving,setSaving]=useState(false)
 const [showForm,setShowForm]=useState(false)
 const [name,setName]=useState("")
 const [role,setRole]=useState("approved_occupant")
 const [relationship,setRelationship]=useState("")
 const [error,setError]=useState<string|null>(null)

 const load=async()=>{
  const supabase=createClient()
  const [h,m,t]=await Promise.all([
   supabase.from("tenant_households").select("id,household_name,status,property_id,company_id,properties(name)").eq("id",params.id).maybeSingle(),
   supabase.from("household_members").select("id,tenant_id,full_name,email,phone,role,relationship,occupancy_status,occupancy_start,occupancy_end").eq("household_id",params.id).order("created_at"),
   supabase.from("tenants").select("id,full_name,email,phone").order("full_name")
  ])
  if(h.error||!h.data)setError(h.error?.message||"Household not found.")
  else setHousehold(h.data as Household)
  if(m.error)setError(m.error.message);else setMembers((m.data||[]) as Member[])
  if(!t.error)setTenantOptions((t.data||[]) as TenantOption[])
  setLoading(false)
 }
 useEffect(()=>{if(params.id)void load()},[params.id])

 const addMember=async(e:React.FormEvent)=>{
  e.preventDefault();setSaving(true);setError(null)
  const supabase=createClient()
  const {data:{user}}=await supabase.auth.getUser()
  if(!user||!household){setError("Your session has expired or the household is unavailable.");setSaving(false);return}
  const {error:insertError}=await supabase.from("household_members").insert({
   user_id:user.id,company_id:household.company_id,household_id:household.id,full_name:name.trim(),
   role,relationship:relationship.trim()||null,occupancy_status:role==="guarantor"?"pending":"pending"
  })
  if(insertError)setError(insertError.message)
  else{setName("");setEmail("");setPhone("");setExistingTenantId("none");setRelationship("");setRole("approved_occupant");setShowForm(false);await load()}
  setSaving(false)
 }

 const updateStatus=async(member:Member,status:string)=>{
  const supabase=createClient()
  const {error:updateError}=await supabase.from("household_members").update({
   occupancy_status:status,approved_at:status==="approved"?new Date().toISOString():null
  }).eq("id",member.id)
  if(updateError)setError(updateError.message);else await load()
 }

 if(loading)return <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin"/>Loading household…</div>
 if(!household)return <div className="py-10 text-sm text-muted-foreground">Household not found. <Link className="text-primary" href="/dashboard/tenants/households">Back to households</Link></div>
 return <div className="space-y-5">
  <PageHeader eyebrow="Household" title={household.household_name} description={household.properties?.name||"Property not assigned"} actions={<Button asChild size="sm" variant="outline"><Link href="/dashboard/tenants/households"><ArrowLeft className="mr-2 size-4"/>Households</Link></Button>}/>
  {error?<div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div>:null}
  <div className="flex items-center justify-between border-b border-border/70 pb-3"><div><h2 className="text-sm font-semibold">Household members</h2><p className="mt-1 text-xs text-muted-foreground">Leaseholders, approved occupants and other related people.</p></div><Button size="sm" onClick={()=>setShowForm(v=>!v)}><Plus className="mr-2 size-4"/>Add person</Button></div>
  {showForm?<form onSubmit={addMember} className="grid gap-3 rounded-lg border border-border/70 bg-card p-4 md:grid-cols-2 lg:grid-cols-3 md:items-end">
   <div className="space-y-1.5"><Label>Link existing tenant (optional)</Label><Select value={existingTenantId} onValueChange={v=>{setExistingTenantId(v);const match=tenantOptions.find(t=>t.id===v);if(match){setName(match.full_name);setEmail(match.email||"");setPhone(match.phone||"")}else{setName("");setEmail("");setPhone("")}}}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="none">Create occupant-only record</SelectItem>{tenantOptions.map(t=><SelectItem key={t.id} value={t.id}>{t.full_name}</SelectItem>)}</SelectContent></Select></div>
   <div className="space-y-1.5"><Label>Full name</Label><Input value={name} onChange={e=>setName(e.target.value)} required/></div>
   <div className="space-y-1.5"><Label>Email (optional)</Label><Input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></div>
   <div className="space-y-1.5"><Label>Phone (optional)</Label><Input value={phone} onChange={e=>setPhone(e.target.value)}/></div>
   <div className="space-y-1.5"><Label>Household role</Label><Select value={role} onValueChange={setRole}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="primary_leaseholder">Primary leaseholder</SelectItem><SelectItem value="co_tenant">Co-tenant</SelectItem><SelectItem value="approved_occupant">Approved occupant</SelectItem><SelectItem value="dependant">Dependant</SelectItem><SelectItem value="authorised_visitor">Authorised visitor</SelectItem></SelectContent></Select></div>
   <div className="space-y-1.5"><Label>Relationship (optional)</Label><Input value={relationship} onChange={e=>setRelationship(e.target.value)} placeholder="e.g. spouse, child"/></div>
   <div className="md:col-span-2 lg:col-span-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><p className="text-[11px] text-muted-foreground">Leaseholders and co-tenants must link to a tenant identity. Other occupants can have a lightweight household-only record.</p><Button type="submit" disabled={saving||!name.trim()}>{saving?<Loader2 className="mr-2 size-4 animate-spin"/>:<Plus className="mr-2 size-4"/>}Add member</Button></div>
  </form>:null}
  <div className="overflow-x-auto border-y border-border/70">
   <table className="w-full min-w-[760px] text-left text-sm"><thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-3 py-3">Person</th><th className="px-3 py-3">Role</th><th className="px-3 py-3">Relationship</th><th className="px-3 py-3">Occupancy</th><th className="px-3 py-3 text-right">Action</th></tr></thead>
    <tbody>{members.length===0?<tr><td colSpan={5} className="px-3 py-12 text-center text-muted-foreground"><Users className="mx-auto mb-2 size-5"/><p>No household members yet</p></td></tr>:members.map(member=><tr key={member.id} className="border-b border-border/50 last:border-0"><td className="px-3 py-3"><p className="font-medium">{member.full_name}</p><p className="text-xs text-muted-foreground">{member.email||member.phone||"No contact added"}</p></td><td className="px-3 py-3 text-xs capitalize text-muted-foreground">{member.role.replaceAll("_"," ")}</td><td className="px-3 py-3 text-xs text-muted-foreground">{member.relationship||"—"}</td><td className="px-3 py-3"><span className="text-xs capitalize text-muted-foreground">{member.occupancy_status}</span></td><td className="px-3 py-3 text-right">{member.occupancy_status==="pending"&&member.<Button size="sm" variant="outline" onClick={()=>void updateStatus(member,"approved")}>Approve occupant</Button>:member.occupancy_status==="approved"?<Button size="sm" variant="ghost" onClick={()=>void updateStatus(member,"moved_out")}>Mark moved out</Button>:null}</td></tr>)}</tbody>
   </table>
  </div>
 </div>
}
