"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { Save, ShieldCheck, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/dashboard/page-header"
import { createClient } from "@/lib/supabase/client"

type ContactRecord = { id: string; contact_type: string; contact_value: string; label: string | null; is_primary: boolean; is_verified: boolean }
type EmergencyContactRecord = { id: string; full_name: string; relationship: string | null; phone: string | null; email: string | null; is_primary: boolean; ended_at: string | null; created_at: string }

type FormState = {
  tenant_type: string; first_name: string; middle_name: string; last_name: string
  legal_name: string; preferred_name: string; email: string; phone: string
  preferred_contact_method: string; preferred_language: string; date_of_birth: string
  nationality: string; organisation_registration_number: string; organisation_registration_country: string; emergency_contact_name: string; emergency_contact_phone: string; emergency_contact_email: string; postal_address: string; city: string; county: string; country: string
}

const emptyForm: FormState = {
  tenant_type: "individual", first_name: "", middle_name: "", last_name: "",
  legal_name: "", preferred_name: "", email: "", phone: "", preferred_contact_method: "",
  preferred_language: "", date_of_birth: "", nationality: "", organisation_registration_number: "", organisation_registration_country: "", emergency_contact_name: "", emergency_contact_phone: "", emergency_contact_email: "", postal_address: "",
  city: "", county: "", country: "Kenya",
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return <section className="border-t border-border/70 py-5 first:border-t-0">
    <div className="grid gap-4 lg:grid-cols-[190px_minmax(0,1fr)]">
      <div><h2 className="text-sm font-semibold">{title}</h2>{description ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p> : null}</div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </div>
  </section>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0 space-y-1.5"><Label className="text-xs text-muted-foreground">{label}</Label>{children}</div>
}

export default function TenantPersonalDetailsPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const [form, setForm] = useState<FormState>(emptyForm)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [contacts, setContacts] = useState<ContactRecord[]>([])
  const [contactType, setContactType] = useState("email")
  const [contactValue, setContactValue] = useState("")
  const [contactLabel, setContactLabel] = useState("")
  const [contactSaving, setContactSaving] = useState(false)
  const [companyId, setCompanyId] = useState<string | null>(null)
  const [canManage, setCanManage] = useState(false)
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContactRecord[]>([])
  const [emergencyName, setEmergencyName] = useState("")
  const [emergencyRelationship, setEmergencyRelationship] = useState("")
  const [emergencyPhone, setEmergencyPhone] = useState("")
  const [emergencyEmail, setEmergencyEmail] = useState("")
  const [editingEmergencyId, setEditingEmergencyId] = useState<string | null>(null)
  const [emergencySaving, setEmergencySaving] = useState(false)

  useEffect(() => {
    let active = true
    const load = async () => {
      const supabase = createClient()
      const [tenantResult, contactsResult, emergencyResult] = await Promise.all([
        supabase.from("tenants")
          .select("company_id,tenant_type,first_name,middle_name,last_name,legal_name,preferred_name,email,phone,preferred_contact_method,preferred_language,date_of_birth,nationality,organisation_registration_number,organisation_registration_country,emergency_contact_name,emergency_contact_phone,emergency_contact_email,postal_address,city,county,country")
          .eq("id", params.id).maybeSingle(),
        supabase.from("tenant_contacts")
          .select("id,contact_type,contact_value,label,is_primary,is_verified")
          .eq("tenant_id", params.id).order("created_at", { ascending: true }),
        supabase.from("tenant_emergency_contacts")
          .select("id,full_name,relationship,phone,email,is_primary,ended_at,created_at")
          .eq("tenant_id", params.id).order("created_at", { ascending: false }),
      ])
      if (!active) return
      if (tenantResult.error) setError(tenantResult.error.message)
      else if (!tenantResult.data) setError("Tenant record not found.")
      else {
        const tenantCompanyId = tenantResult.data.company_id || null
        setCompanyId(tenantCompanyId)
        if (tenantCompanyId) {
          const { data: allowed, error: permissionError } = await supabase.rpc("is_company_admin", { p_company_id: tenantCompanyId })
          setCanManage(!permissionError && allowed === true)
        } else {
          setCanManage(true)
        }
        setForm({ ...emptyForm, ...Object.fromEntries(Object.entries(tenantResult.data).map(([k,v]) => [k, v == null ? "" : String(v)])) } as FormState)
      }
      if (contactsResult.error) setError(contactsResult.error.message)
      else setContacts((contactsResult.data || []) as ContactRecord[])
      if (emergencyResult.error) setError(emergencyResult.error.message)
      else setEmergencyContacts((emergencyResult.data || []) as EmergencyContactRecord[])
      setLoading(false)
    }
    if (params.id) void load()
    return () => { active = false }
  }, [params.id])

  const set = (key: keyof FormState, value: string) => {
    setForm(current => ({ ...current, [key]: value }))
    setSaved(false)
  }

  const refreshContacts = async () => {
    const supabase = createClient()
    const { data, error: refreshError } = await supabase.from("tenant_contacts")
      .select("id,contact_type,contact_value,label,is_primary,is_verified")
      .eq("tenant_id", params.id).order("created_at", { ascending: true })
    if (refreshError) setError(refreshError.message)
    else setContacts((data || []) as ContactRecord[])
  }

  const addContact = async () => {
    if (!canManage || !contactValue.trim()) return
    setContactSaving(true)
    setError(null)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setError("Your session has expired. Sign in again.")
      setContactSaving(false)
      return
    }
    const { error: insertError } = await supabase.from("tenant_contacts").insert({
      user_id: user.id,
      company_id: companyId,
      tenant_id: params.id,
      contact_type: contactType,
      contact_value: contactValue.trim(),
      label: contactLabel.trim() || null,
    })
    if (insertError) setError(insertError.message)
    else {
      setContactValue("")
      setContactLabel("")
      await refreshContacts()
    }
    setContactSaving(false)
  }

  const makeContactPrimary = async (contactId: string) => {
    if (!canManage) return
    setContactSaving(true)
    const supabase = createClient()
    const { error: primaryError } = await supabase.rpc("set_tenant_contact_primary", { p_contact_id: contactId })
    if (primaryError) setError(primaryError.message)
    else await refreshContacts()
    setContactSaving(false)
  }

  const removeContact = async (contactId: string) => {
    if (!canManage) return
    setContactSaving(true)
    const supabase = createClient()
    const { error: deleteError } = await supabase.from("tenant_contacts").delete().eq("id", contactId)
    if (deleteError) setError(deleteError.message)
    else await refreshContacts()
    setContactSaving(false)
  }

  const refreshEmergencyContacts = async () => {
    const supabase = createClient()
    const { data, error: refreshError } = await supabase.from("tenant_emergency_contacts")
      .select("id,full_name,relationship,phone,email,is_primary,ended_at,created_at")
      .eq("tenant_id", params.id).order("created_at", { ascending: false })
    if (refreshError) setError(refreshError.message)
    else setEmergencyContacts((data || []) as EmergencyContactRecord[])
  }

  const saveEmergencyContact = async () => {
    if (!canManage || !emergencyName.trim()) return
    setEmergencySaving(true)
    setError(null)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setError("Your session has expired. Sign in again.")
      setEmergencySaving(false)
      return
    }
    const values = {
      full_name: emergencyName.trim(),
      relationship: emergencyRelationship.trim() || null,
      phone: emergencyPhone.trim() || null,
      email: emergencyEmail.trim() || null,
      updated_at: new Date().toISOString(),
    }
    let writeError: { message: string } | null = null
    let insertedId: string | null = null
    if (editingEmergencyId) {
      const { error: updateError } = await supabase.from("tenant_emergency_contacts").update(values).eq("id", editingEmergencyId)
      writeError = updateError
    } else {
      const { data: inserted, error: insertError } = await supabase.from("tenant_emergency_contacts").insert({
        ...values,
        user_id: user.id,
        company_id: companyId,
        tenant_id: params.id,
        is_primary: false,
      }).select("id").single()
      writeError = insertError
      insertedId = inserted?.id || null
    }
    if (writeError) {
      setError(writeError.message)
    } else {
      const hasActiveContacts = emergencyContacts.some(contact => !contact.ended_at)
      if (insertedId && !hasActiveContacts) {
        const { error: primaryError } = await supabase.rpc("set_tenant_emergency_contact_primary", { p_contact_id: insertedId })
        if (primaryError) setError(primaryError.message)
      }
      setEmergencyName("")
      setEmergencyRelationship("")
      setEmergencyPhone("")
      setEmergencyEmail("")
      setEditingEmergencyId(null)
      await refreshEmergencyContacts()
    }
    setEmergencySaving(false)
  }

  const editEmergencyContact = (contact: EmergencyContactRecord) => {
    if (!canManage) return
    setEditingEmergencyId(contact.id)
    setEmergencyName(contact.full_name)
    setEmergencyRelationship(contact.relationship || "")
    setEmergencyPhone(contact.phone || "")
    setEmergencyEmail(contact.email || "")
  }

  const makeEmergencyPrimary = async (contactId: string) => {
    if (!canManage) return
    const supabase = createClient()
    const { error: primaryError } = await supabase.rpc("set_tenant_emergency_contact_primary", { p_contact_id: contactId })
    if (primaryError) setError(primaryError.message)
    else await refreshEmergencyContacts()
  }

  const endEmergencyContact = async (contactId: string) => {
    if (!canManage) return
    const supabase = createClient()
    const { error: endError } = await supabase.rpc("end_tenant_emergency_contact", { p_contact_id: contactId })
    if (endError) setError(endError.message)
    else await refreshEmergencyContacts()
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canManage) return
    setSaving(true); setError(null); setSaved(false)
    const supabase = createClient()
    const fullName = form.tenant_type === "individual"
      ? [form.first_name, form.middle_name, form.last_name].filter(Boolean).join(" ").trim()
      : form.legal_name.trim()
    if (!fullName) {
      setError(form.tenant_type === "individual" ? "Enter the tenant's first and last name." : "Enter the registered organisation name.")
      setSaving(false); return
    }
    const { error: saveError } = await supabase.from("tenants").update({
      tenant_type: form.tenant_type,
      first_name: form.first_name.trim() || null,
      middle_name: form.middle_name.trim() || null,
      last_name: form.last_name.trim() || null,
      legal_name: form.legal_name.trim() || null,
      preferred_name: form.preferred_name.trim() || null,
      full_name: fullName,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      preferred_contact_method: form.preferred_contact_method || null,
      preferred_language: form.preferred_language.trim() || null,
      date_of_birth: form.date_of_birth || null,
      nationality: form.nationality.trim() || null,
      emergency_contact_name: form.emergency_contact_name.trim() || null,
      emergency_contact_phone: form.emergency_contact_phone.trim() || null,
      emergency_contact_email: form.emergency_contact_email.trim() || null,
      postal_address: form.postal_address.trim() || null,
      city: form.city.trim() || null,
      county: form.county.trim() || null,
      country: form.country.trim() || null,
      updated_at: new Date().toISOString(),
    }).eq("id", params.id)
    if (saveError) setError(saveError.message)
    else setSaved(true)
    setSaving(false)
    router.refresh()
  }

  if (loading) return <p role="status" aria-live="polite" className="py-8 text-sm text-muted-foreground">Loading personal details…</p>

  return <div className="space-y-5">
    <PageHeader eyebrow="Tenant workspace" title="Personal details" description="Identity and contact information, kept separate from tenancy terms." />
    {error ? <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div> : null}
    {!canManage ? <p className="border-y border-border/60 py-3 text-xs text-muted-foreground">Read-only access: ask a workspace administrator or manager to update this tenant identity.</p> : null}
    <form onSubmit={save} className="rounded-lg border border-border/70 bg-card px-4 sm:px-6">
      <fieldset disabled={!canManage} className="contents">
      <Section title="Identity type" description="Choose the identity record type. This does not change the tenancy or lease.">
        <Field label="Tenant type"><Select value={form.tenant_type} onValueChange={v => set("tenant_type",v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="individual">Individual</SelectItem><SelectItem value="organisation">Organisation</SelectItem></SelectContent></Select></Field>
        <div className="flex items-end gap-2 text-xs text-muted-foreground"><UserRound className="size-4 shrink-0"/> Identity reference remains attached to the existing tenant record.</div>
      </Section>
      {form.tenant_type === "individual" ? <Section title="Legal identity" description="Use the person's legal name for agreements. Preferred name is optional.">
        <Field label="First name"><Input value={form.first_name} onChange={e=>set("first_name",e.target.value)} required /></Field>
        <Field label="Middle name"><Input value={form.middle_name} onChange={e=>set("middle_name",e.target.value)} /></Field>
        <Field label="Last name"><Input value={form.last_name} onChange={e=>set("last_name",e.target.value)} required /></Field>
        <Field label="Preferred name"><Input value={form.preferred_name} onChange={e=>set("preferred_name",e.target.value)} /></Field>
        <Field label="Date of birth (optional)"><Input type="date" value={form.date_of_birth} onChange={e=>set("date_of_birth",e.target.value)} /></Field>
        <Field label="Nationality (optional)"><Input value={form.nationality} onChange={e=>set("nationality",e.target.value)} /></Field>
      </Section> : <Section title="Organisation identity" description="Registered entity details for an organisation tenant.">
        <Field label="Registered legal name"><Input value={form.legal_name} onChange={e=>set("legal_name",e.target.value)} required /></Field>
        <Field label="Trading / preferred name"><Input value={form.preferred_name} onChange={e=>set("preferred_name",e.target.value)} /></Field>
        <Field label="Registration number (optional)"><Input value={form.organisation_registration_number} onChange={e=>set("organisation_registration_number",e.target.value)} /></Field>
        <Field label="Registration country"><Input value={form.organisation_registration_country} onChange={e=>set("organisation_registration_country",e.target.value)} placeholder="e.g. Kenya" /></Field>
      </Section>}
      <Section title="Contact channels" description="Primary contact details and additional channels. Choose a primary value for each contact type.">
        <Field label="Email"><Input type="email" value={form.email} onChange={e=>set("email",e.target.value)} /></Field>
        <Field label="Phone"><Input value={form.phone} onChange={e=>set("phone",e.target.value)} /></Field>
        <Field label="Preferred contact method"><Select value={form.preferred_contact_method || "unset"} onValueChange={v=>set("preferred_contact_method",v==="unset"?"":v)}><SelectTrigger><SelectValue placeholder="Choose a channel"/></SelectTrigger><SelectContent><SelectItem value="unset">Not specified</SelectItem><SelectItem value="phone">Phone</SelectItem><SelectItem value="email">Email</SelectItem><SelectItem value="sms">SMS</SelectItem><SelectItem value="whatsapp">WhatsApp</SelectItem></SelectContent></Select></Field>
        <Field label="Preferred language"><Input value={form.preferred_language} onChange={e=>set("preferred_language",e.target.value)} placeholder="e.g. English, Kiswahili"/></Field>
      </Section>
      <Section title="Additional contact channels" description="Add alternate email addresses, phone numbers or WhatsApp contacts without overwriting the primary tenant contact.">
        <div className="sm:col-span-2 space-y-3">
          <div className="grid gap-2 sm:grid-cols-[150px_1fr_150px_auto]">
            <Select value={contactType} onValueChange={setContactType}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="email">Email</SelectItem><SelectItem value="phone">Phone</SelectItem><SelectItem value="whatsapp">WhatsApp</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent></Select>
            <Input value={contactValue} onChange={e=>setContactValue(e.target.value)} placeholder="Contact value"/>
            <Input value={contactLabel} onChange={e=>setContactLabel(e.target.value)} placeholder="Label (optional)"/>
            <Button type="button" size="sm" variant="outline" disabled={contactSaving||!contactValue.trim()} onClick={() => void addContact()}>Add channel</Button>
          </div>
          <div className="overflow-x-auto border-y border-border/60"><table className="w-full text-left text-xs"><thead><tr className="text-[10px] uppercase tracking-wider text-muted-foreground"><th className="px-2 py-2">Type</th><th className="px-2 py-2">Contact</th><th className="px-2 py-2">Label</th><th className="px-2 py-2">Verification</th><th className="px-2 py-2 text-right"> </th></tr></thead><tbody>{contacts.length===0?<tr><td colSpan={5} className="px-2 py-4 text-muted-foreground">No additional contact channels recorded.</td></tr>:contacts.map(contact=><tr key={contact.id} className="border-t border-border/50"><td className="px-2 py-2 capitalize">{contact.contact_type}</td><td className="px-2 py-2 font-medium">{contact.contact_value}{contact.is_primary ? <span className="ml-2 text-[10px] font-semibold text-primary">Primary</span> : null}</td><td className="px-2 py-2 text-muted-foreground">{contact.label||"—"}</td><td className="px-2 py-2 text-muted-foreground">{contact.is_verified?"Verified":"Unverified"}</td><td className="px-2 py-2 text-right"><div className="flex justify-end gap-1">{!contact.is_primary ? <Button type="button" size="sm" variant="ghost" className="h-7 px-2" disabled={contactSaving} onClick={() => void makeContactPrimary(contact.id)}>Make primary</Button> : null}<Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-destructive" disabled={contactSaving} onClick={() => void removeContact(contact.id)}>Remove</Button></div></td></tr>)}</tbody></table></div>
        </div>
      </Section>
      <Section title="Emergency contacts" description="Manage more than one trusted contact. Ending a contact keeps it in the tenant's history rather than deleting the record.">
        <div className="sm:col-span-2 space-y-4">
          <div role="group" aria-label="Emergency contact details" className="grid gap-3 border-b border-border/60 pb-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Contact name"><Input value={emergencyName} onChange={event => setEmergencyName(event.target.value)} placeholder="Full name" /></Field>
            <Field label="Relationship"><Input value={emergencyRelationship} onChange={event => setEmergencyRelationship(event.target.value)} placeholder="e.g. spouse, sibling" /></Field>
            <Field label="Phone"><Input value={emergencyPhone} onChange={event => setEmergencyPhone(event.target.value)} placeholder="+254…" /></Field>
            <Field label="Email"><Input type="email" value={emergencyEmail} onChange={event => setEmergencyEmail(event.target.value)} placeholder="name@example.com" /></Field>
            <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
              <Button type="button" size="sm" disabled={emergencySaving || !emergencyName.trim()} onClick={() => void saveEmergencyContact()}>{emergencySaving ? "Saving…" : editingEmergencyId ? "Save contact" : "Add emergency contact"}</Button>
              {editingEmergencyId ? <Button type="button" size="sm" variant="ghost" onClick={() => { setEditingEmergencyId(null); setEmergencyName(""); setEmergencyRelationship(""); setEmergencyPhone(""); setEmergencyEmail("") }}>Cancel edit</Button> : null}
            </div>
          </div>
          <div className="overflow-x-auto border-y border-border/60">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead><tr className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-2 py-2.5">Contact</th><th className="px-2 py-2.5">Relationship</th><th className="px-2 py-2.5">Phone / email</th><th className="px-2 py-2.5">Record</th><th className="px-2 py-2.5 text-right">Actions</th></tr></thead>
              <tbody>
                {emergencyContacts.length === 0 ? <tr><td colSpan={5} className="px-2 py-5 text-muted-foreground">No emergency contacts recorded yet.</td></tr> : emergencyContacts.map(contact => (
                  <tr key={contact.id} className="border-t border-border/50">
                    <td className="px-2 py-3 font-medium">{contact.full_name}{contact.is_primary && !contact.ended_at ? <span className="ml-2 text-[10px] font-semibold text-primary">Primary</span> : null}</td>
                    <td className="px-2 py-3 text-muted-foreground">{contact.relationship || "—"}</td>
                    <td className="px-2 py-3 text-muted-foreground">{contact.phone || contact.email || "—"}{contact.phone && contact.email ? <span className="block">{contact.email}</span> : null}</td>
                    <td className="px-2 py-3 text-muted-foreground">{contact.ended_at ? `Ended ${new Date(contact.ended_at).toLocaleDateString()}` : "Active"}</td>
                    <td className="px-2 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        {!contact.ended_at ? <>
                          {!contact.is_primary ? <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => void makeEmergencyPrimary(contact.id)}>Make primary</Button> : null}
                          <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => editEmergencyContact(contact)}>Edit</Button>
                          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-destructive" onClick={() => void endEmergencyContact(contact.id)}>End</Button>
                        </> : <span className="px-2 text-[11px] text-muted-foreground">History</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Section>
      <Section title="Postal address" description="Optional correspondence address. This is not assumed to be the rental property's address.">
        <Field label="Address"><Textarea value={form.postal_address} onChange={e=>set("postal_address",e.target.value)} rows={2}/></Field>
        <Field label="City / town"><Input value={form.city} onChange={e=>set("city",e.target.value)}/></Field>
        <Field label="County / region"><Input value={form.county} onChange={e=>set("county",e.target.value)}/></Field>
        <Field label="Country"><Input value={form.country} onChange={e=>set("country",e.target.value)}/></Field>
      </Section>
      <div className="flex flex-col gap-3 border-t border-border/70 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4"/>Sensitive identity numbers are not displayed on this page.</p>
        <div className="flex items-center gap-3"><span role="status" className="text-xs text-emerald-600">{saved ? "Changes saved" : ""}</span><Button type="submit" size="sm" disabled={saving}><Save className="mr-2 size-4"/>{saving ? "Saving…" : "Save details"}</Button></div>
      </div>
      </fieldset>
    </form>
  </div>
}
