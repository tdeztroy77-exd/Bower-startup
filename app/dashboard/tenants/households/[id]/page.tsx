"use client"

import type React from "react"
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowLeft, Loader2, Plus, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/dashboard/page-header"
import { createClient } from "@/lib/supabase/client"
import { apiFetch } from "@/lib/api/client"

type Member = {
  id: string
  tenant_id: string | null
  full_name: string
  email: string | null
  phone: string | null
  role: string
  relationship: string | null
  occupancy_status: string
  occupancy_start: string | null
  occupancy_end: string | null
  approved_by: string | null
  approved_at: string | null
}
type Household = {
  id: string
  household_name: string
  status: string
  property_id: string | null
  company_id: string | null
  primary_tenant_id: string | null
  properties?: { name: string } | null
}
type TenantOption = { id: string; full_name: string; email: string | null; phone: string | null; company_id: string | null; property_id: string | null }

export default function HouseholdDetailPage() {
  const params = useParams<{ id: string }>()
  const [household, setHousehold] = useState<Household | null>(null)
  const [canManage, setCanManage] = useState(false)
  const [members, setMembers] = useState<Member[]>([])
  const [tenantOptions, setTenantOptions] = useState<TenantOption[]>([])
  const [propertyOptions, setPropertyOptions] = useState<{ id: string; name: string; company_id: string | null }[]>([])
  const [editingHousehold, setEditingHousehold] = useState(false)
  const [householdName, setHouseholdName] = useState("")
  const [householdPropertyId, setHouseholdPropertyId] = useState("none")
  const [householdSaving, setHouseholdSaving] = useState(false)
  const [existingTenantId, setExistingTenantId] = useState("none")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState("")
  const [role, setRole] = useState("approved_occupant")
  const [relationship, setRelationship] = useState("")
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const supabase = createClient()
    const [householdResult, memberResult, tenantResult, propertyResult] = await Promise.all([
      supabase.from("tenant_households")
        .select("id,household_name,status,property_id,company_id,primary_tenant_id,properties(name)")
        .eq("id", params.id).maybeSingle(),
      supabase.from("household_members")
        .select("id,tenant_id,full_name,email,phone,role,relationship,occupancy_status,occupancy_start,occupancy_end,approved_by,approved_at")
        .eq("household_id", params.id).order("created_at", { ascending: false }),
      apiFetch<TenantOption[]>("/api/tenants").then((data) => ({ data, error: null })).catch((error) => ({ data: null, error })),
      supabase.from("properties").select("id,name,company_id").order("name"),
    ])

    if (householdResult.error || !householdResult.data) {
      setError(householdResult.error?.message || "Household not found.")
      setHousehold(null)
      setCanManage(false)
    } else {
      setHousehold(householdResult.data as Household)
      setHouseholdName(householdResult.data.household_name)
      setHouseholdPropertyId(householdResult.data.property_id || "none")
      const { data: allowed, error: permissionError } = await supabase.rpc("can_manage_tenant_household", { p_household_id: params.id })
      setCanManage(!permissionError && allowed === true)
      setError(null)
    }
    if (memberResult.error) setError(memberResult.error.message)
    else setMembers((memberResult.data || []) as Member[])
    if (!tenantResult.error) setTenantOptions((tenantResult.data || []).filter((tenant: { company_id: string | null; property_id: string | null }) => tenant.company_id === householdResult.data?.company_id && tenant.property_id === householdResult.data?.property_id) as TenantOption[])
    if (!propertyResult.error) {
      const availableProperties = propertyResult.data || []
      const permissionResults = await Promise.all(availableProperties.map(async (property: { id: string; company_id: string | null }) => {
        if (!property.company_id) return property.id
        const { data: allowed, error: permissionError } = await supabase.rpc("can_manage_tenant_property", { p_property_id: property.id })
        return !permissionError && allowed === true ? property.id : null
      }))
      const manageablePropertyIds = new Set(permissionResults.filter((id): id is string => Boolean(id)))
      setPropertyOptions(availableProperties.filter((property: { id: string; company_id: string | null }) => property.company_id === householdResult.data?.company_id && (!property.company_id || manageablePropertyIds.has(property.id))))
    }
    setLoading(false)
  }, [params.id])

  useEffect(() => { if (params.id) void load() }, [params.id, load])

  const saveHousehold = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canManage || !household || !householdName.trim()) return
    setHouseholdSaving(true)
    setError(null)
    const selectedProperty = propertyOptions.find(property => property.id === householdPropertyId)
    if (selectedProperty && selectedProperty.company_id !== household.company_id) {
      setError("A household cannot be moved between personal and company workspaces. Choose a property in the existing workspace.")
      setHouseholdSaving(false)
      return
    }
    const nextCompanyId = household.company_id
    const supabase = createClient()
    const { error: updateError } = await supabase.from("tenant_households").update({
      household_name: householdName.trim(),
      property_id: householdPropertyId === "none" ? null : householdPropertyId,
      company_id: nextCompanyId,
      updated_at: new Date().toISOString(),
    }).eq("id", household.id)
    if (updateError) setError(updateError.message)
    else {
      setEditingHousehold(false)
      await load()
    }
    setHouseholdSaving(false)
  }

  const addMember = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canManage) return
    setSaving(true)
    setError(null)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user || !household) {
      setError("Your session has expired or the household is unavailable.")
      setSaving(false)
      return
    }
    if ((role === "primary_leaseholder" || role === "co_tenant") && existingTenantId === "none") {
      setError("A leaseholder or co-tenant must be linked to a tenant identity. Use an occupant-only record for other household members.")
      setSaving(false)
      return
    }
    if (role === "primary_leaseholder" && members.some(member =>
      member.role === "primary_leaseholder" && ["pending", "approved"].includes(member.occupancy_status)
    )) {
      setError("This household already has a pending or approved primary leaseholder.")
      setSaving(false)
      return
    }
    const { error: insertError } = await supabase.from("household_members").insert({
      user_id: user.id,
      company_id: household.company_id,
      household_id: household.id,
      tenant_id: existingTenantId === "none" ? null : existingTenantId,
      full_name: name.trim(),
      email: email.trim() || null,
      phone: phone.trim() || null,
      role,
      relationship: relationship.trim() || null,
      occupancy_status: "pending",
    })
    if (insertError) {
      setError(insertError.message)
    } else {
      setName("")
      setEmail("")
      setPhone("")
      setExistingTenantId("none")
      setRelationship("")
      setRole("approved_occupant")
      setShowForm(false)
      await load()
    }
    setSaving(false)
  }

  const declineMember = async (member: Member) => {
    if (!canManage || member.occupancy_status !== "pending") return
    const supabase = createClient()
    const { error: declineError } = await supabase.from("household_members").update({
      occupancy_status: "declined",
      approved_by: null,
      approved_at: null,
      occupancy_end: null,
      updated_at: new Date().toISOString(),
    }).eq("id", member.id)
    if (declineError) setError(declineError.message)
    else await load()
  }

  const updateStatus = async (member: Member, status: "approved" | "moved_out") => {
    if (!canManage) return
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setError("Your session has expired. Sign in again.")
      return
    }
    if (member.role === "primary_leaseholder") {
      if (!member.tenant_id) {
        setError("A primary leaseholder must be linked to a tenant identity.")
        return
      }
      const { error: primaryError } = await supabase.rpc("set_household_primary_leaseholder", {
        p_member_id: member.id,
        p_status: status,
      })
      if (primaryError) {
        setError(primaryError.message)
        return
      }
      await load()
      return
    }

    const now = new Date().toISOString()
    const { error: updateError } = await supabase.from("household_members").update({
      occupancy_status: status,
      approved_by: status === "approved" ? user.id : member.approved_by,
      approved_at: status === "approved" ? (member.approved_at || now) : member.approved_at,
      occupancy_start: status === "approved" ? (member.occupancy_start || now.slice(0, 10)) : member.occupancy_start,
      occupancy_end: status === "moved_out" ? now.slice(0, 10) : null,
      updated_at: now,
    }).eq("id", member.id)

    if (updateError) {
      setError(updateError.message)
      return
    }
    await load()
  }

  if (loading) return <p role="status" aria-live="polite" className="py-8 text-sm text-muted-foreground">Loading household…</p>
  if (!household) return <div className="py-10 text-sm text-muted-foreground">Household not found. <Link className="text-primary" href="/dashboard/tenants/households">Back to households</Link></div>

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Household"
        title={household.household_name}
        description={household.properties?.name || "Property not assigned"}
        actions={<div className="flex items-center gap-2">{canManage ? <Button size="sm" variant="outline" onClick={() => setEditingHousehold(value => !value)}> {editingHousehold ? "Close edit" : "Edit household"} </Button> : null}<Button asChild size="sm" variant="outline"><Link href="/dashboard/tenants/households"><ArrowLeft className="mr-2 size-4" />Households</Link></Button></div>}
      />
      {editingHousehold ? (
        <form onSubmit={saveHousehold} className="grid gap-3 border-y border-border/70 py-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="space-y-1.5"><Label htmlFor="household-edit-name">Household name</Label><Input id="household-edit-name" value={householdName} onChange={event => setHouseholdName(event.target.value)} required /></div>
          <div className="space-y-1.5"><Label>Associated property</Label><Select value={householdPropertyId} onValueChange={setHouseholdPropertyId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Not assigned</SelectItem>{propertyOptions.filter(property => property.company_id === household.company_id).map(property => <SelectItem key={property.id} value={property.id}>{property.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="flex gap-2"><Button type="submit" size="sm" disabled={householdSaving || !householdName.trim()}>{householdSaving ? "Saving…" : "Save changes"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => { setEditingHousehold(false); setHouseholdName(household.household_name); setHouseholdPropertyId(household.property_id || "none") }}>Cancel</Button></div>
        </form>
      ) : null}
      {error ? <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div> : null}
      <div className="flex items-center justify-between border-b border-border/70 pb-3">
        <div><h2 className="text-sm font-semibold">Household members</h2><p className="mt-1 text-xs text-muted-foreground">Leaseholders, co-tenants and approved occupants.</p></div>
        {canManage ? <Button size="sm" onClick={() => setShowForm(value => !value)}><Plus className="mr-2 size-4" />Add person</Button> : null}
      </div>
      {showForm && canManage ? (
        <form onSubmit={addMember} className="grid gap-3 border-y border-border/70 py-4 md:grid-cols-2 lg:grid-cols-3 md:items-end">
          <div className="space-y-1.5">
            <Label>Link existing tenant (optional)</Label>
            <Select value={existingTenantId} onValueChange={value => {
              setExistingTenantId(value)
              const match = tenantOptions.find(tenant => tenant.id === value)
              if (match) { setName(match.full_name); setEmail(match.email || ""); setPhone(match.phone || "") }
              else { setName(""); setEmail(""); setPhone("") }
            }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Create occupant-only record</SelectItem>
                {tenantOptions.map(tenant => <SelectItem key={tenant.id} value={tenant.id}>{tenant.full_name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label>Full name</Label><Input value={name} onChange={event => setName(event.target.value)} required disabled={existingTenantId !== "none"} /></div>
          <div className="space-y-1.5"><Label>Email (optional)</Label><Input type="email" value={email} onChange={event => setEmail(event.target.value)} disabled={existingTenantId !== "none"} /></div>
          <div className="space-y-1.5"><Label>Phone (optional)</Label><Input value={phone} onChange={event => setPhone(event.target.value)} disabled={existingTenantId !== "none"} /></div>
          <div className="space-y-1.5">
            <Label>Household role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="primary_leaseholder">Primary leaseholder</SelectItem>
                <SelectItem value="co_tenant">Co-tenant</SelectItem>
                <SelectItem value="approved_occupant">Approved occupant</SelectItem>
                <SelectItem value="dependant">Dependant</SelectItem>
                <SelectItem value="authorised_visitor">Authorised visitor</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label>Relationship (optional)</Label><Input value={relationship} onChange={event => setRelationship(event.target.value)} placeholder="e.g. spouse, child" /></div>
          <div className="md:col-span-2 lg:col-span-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] text-muted-foreground">Leaseholders and co-tenants must link to a tenant identity. Other occupants can have a lightweight household-only record.</p>
            <Button type="submit" disabled={saving || !name.trim()}>{saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Plus className="mr-2 size-4" />}Add member</Button>
          </div>
        </form>
      ) : null}
      <div className="overflow-x-auto border-y border-border/70">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-3 py-3">Person</th><th className="px-3 py-3">Role</th><th className="px-3 py-3">Relationship</th><th className="px-3 py-3">Occupancy</th><th className="px-3 py-3">Occupancy period</th><th className="px-3 py-3">Approval record</th><th className="px-3 py-3 text-right">Action</th></tr></thead>
          <tbody>
            {members.length === 0 ? <tr><td colSpan={7} className="px-3 py-12 text-center text-muted-foreground"><Users className="mx-auto mb-2 size-5" /><p>No household members yet</p></td></tr> :
              members.map(member => <tr key={member.id} className="border-b border-border/50 last:border-0">
                <td className="px-3 py-3"><p className="font-medium">{member.tenant_id ? <Link href={`/dashboard/tenants/${member.tenant_id}`} className="hover:text-primary hover:underline">{member.full_name}</Link> : member.full_name}</p><p className="text-xs text-muted-foreground">{member.email || member.phone || "No contact added"}</p></td>
                <td className="px-3 py-3 text-xs capitalize text-muted-foreground">{member.role.replaceAll("_", " ")}</td>
                <td className="px-3 py-3 text-xs text-muted-foreground">{member.relationship || "—"}</td>
                <td className="px-3 py-3"><span className="text-xs capitalize text-muted-foreground">{member.occupancy_status}</span></td>
                <td className="px-3 py-3 text-xs tabular-nums text-muted-foreground">{member.occupancy_start || "—"}{member.occupancy_end ? ` – ${member.occupancy_end}` : member.occupancy_start ? " – Current" : ""}</td>
                <td className="px-3 py-3 text-xs text-muted-foreground">{member.approved_at ? <><span>Approved {new Date(member.approved_at).toLocaleDateString()}</span><span className="block font-mono text-[10px]">By {member.approved_by?.slice(0, 8).toUpperCase() || "Unknown"}</span></> : "Not approved"}</td>
                <td className="px-3 py-3 text-right">
                  {canManage && member.occupancy_status === "pending" ? <div className="flex justify-end gap-1"><Button size="sm" variant="outline" onClick={() => void updateStatus(member, "approved")}>Approve</Button><Button size="sm" variant="ghost" className="text-destructive" onClick={() => void declineMember(member)}>Decline</Button></div> :
                    canManage && member.occupancy_status === "approved" ? <Button size="sm" variant="ghost" onClick={() => void updateStatus(member, "moved_out")}>Mark moved out</Button> : null}
                </td>
              </tr>)
            }
          </tbody>
        </table>
      </div>
    </div>
  )
}
