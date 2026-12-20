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
import { apiFetch } from "@/lib/api/client"

type ContactRecord = { id: string; contact_type: string; contact_value: string; label: string | null; is_primary: boolean; is_verified: boolean }
type EmergencyContactRecord = { id: string; full_name: string; relationship: string | null; phone: string | null; email: string | null; is_primary: boolean; ended_at: string | null; created_at: string }

type FormState = {
  tenant_type: string; first_name: string; middle_name: string; last_name: string
  legal_name: string; preferred_name: string; email: string; phone: string
  preferred_contact_method: string; preferred_language: string; date_of_birth: string
  nationality: string; organisation_registration_number: string; organisation_registration_country: string; postal_address: string; city: string; county: string; country: string
}

const emptyForm: FormState = {
  tenant_type: "individual", first_name: "", middle_name: "", last_name: "",
  legal_name: "", preferred_name: "", email: "", phone: "", preferred_contact_method: "",
  preferred_language: "", date_of_birth: "", nationality: "", organisation_registration_number: "", organisation_registration_country: "", postal_address: "",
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
      try {
        const data = await apiFetch<{
          tenant: Partial<FormState> & { company_id: string | null }
          privateDetails: Partial<FormState> | null
          contacts: ContactRecord[]
          emergencyContacts: EmergencyContactRecord[]
          canManage: boolean
        }>(`/api/tenants/${params.id}/personal-data`)
        if (!active) return
        setCanManage(data.canManage)
        setForm({ ...emptyForm, ...data.tenant, ...(data.privateDetails || {}) } as FormState)
        setContacts(data.contacts || [])
        setEmergencyContacts(data.emergencyContacts || [])
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Could not load tenant details.")
      } finally {
        if (active) setLoading(false)
      }
    }
    if (params.id) void load()
    return () => { active = false }
  }, [params.id])

  const set = (key: keyof FormState, value: string) => {
    setForm(current => ({ ...current, [key]: value }))
    setSaved(false)
  }

  const refreshContacts = async () => {
    const data = await apiFetch<{
      contacts: ContactRecord[]
      emergencyContacts: EmergencyContactRecord[]
    }>(`/api/tenants/${params.id}/personal-data`)
    setContacts(data.contacts || [])
    setEmergencyContacts(data.emergencyContacts || [])
  }

  const addContact = async () => {
    if (!canManage || !contactValue.trim()) return
    setContactSaving(true)
    setError(null)
    try {
      await apiFetch(`/api/tenants/${params.id}/personal-data`, {
        method: "POST",
        body: { kind: "contact", contact_type: contactType, contact_value: contactValue.trim(), label: contactLabel.trim() || null },
      })
      setContactValue("")
      setContactLabel("")
      await refreshContacts()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not add contact channel.")
    } finally {
      setContactSaving(false)
    }
  }
  const makeContactPrimary = async (contactId: string) => {
    if (!canManage) return
    setContactSaving(true)
    try {
      await apiFetch(`/api/tenants/${params.id}/personal-data`, { method: "PATCH", body: { kind: "contact-primary", id: contactId } })
      await refreshContacts()
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not update the primary contact.")
    } finally {
      setContactSaving(false)
    }
  }
  const removeContact = async (contactId: string) => {
    if (!canManage) return
    setContactSaving(true)
    try {
      await apiFetch(`/api/tenants/${params.id}/personal-data`, { method: "DELETE", body: { kind: "contact", id: contactId } })
      await refreshContacts()
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not remove contact channel.")
    } finally {
      setContactSaving(false)
    }
  }
  const refreshEmergencyContacts = refreshContacts

  const saveEmergencyContact = async () => {
    if (!canManage || !emergencyName.trim()) return
    setEmergencySaving(true)
    setError(null)
    try {
      const values = {
        full_name: emergencyName.trim(),
        relationship: emergencyRelationship.trim() || null,
        phone: emergencyPhone.trim() || null,
        email: emergencyEmail.trim() || null,
      }
      if (editingEmergencyId) {
        await apiFetch(`/api/tenants/${params.id}/personal-data`, {
          method: "PATCH",
          body: { kind: "emergency", id: editingEmergencyId, ...values },
        })
      } else {
        await apiFetch(`/api/tenants/${params.id}/personal-data`, {
          method: "POST",
          body: { kind: "emergency", ...values },
        })
      }
      setEmergencyName("")
      setEmergencyRelationship("")
      setEmergencyPhone("")
      setEmergencyEmail("")
      setEditingEmergencyId(null)
      await refreshEmergencyContacts()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save emergency contact.")
    } finally {
      setEmergencySaving(false)
    }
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
    try {
      await apiFetch(`/api/tenants/${params.id}/personal-data`, { method: "PATCH", body: { kind: "emergency-primary", id: contactId } })
      await refreshEmergencyContacts()
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not update the primary emergency contact.")
    }
  }

  const endEmergencyContact = async (contactId: string) => {
    if (!canManage) return
    try {
      await apiFetch(`/api/tenants/${params.id}/personal-data`, { method: "PATCH", body: { kind: "emergency-end", id: contactId } })
      await refreshEmergencyContacts()
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not end emergency contact.")
    }
  }
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canManage) return
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      await apiFetch(`/api/tenants/${params.id}/personal-data`, {
        method: "PUT",
        body: {
          tenant_type: form.tenant_type,
          first_name: form.first_name,
          middle_name: form.middle_name,
          last_name: form.last_name,
          legal_name: form.legal_name,
          preferred_name: form.preferred_name,
          email: form.email,
          phone: form.phone,
          preferred_contact_method: form.preferred_contact_method,
          preferred_language: form.preferred_language,
          date_of_birth: form.date_of_birth,
          nationality: form.nationality,
          organisation_registration_number: form.organisation_registration_number,
          organisation_registration_country: form.organisation_registration_country,
          postal_address: form.postal_address,
          city: form.city,
          county: form.county,
          country: form.country,
        },
      })
      setSaved(true)
      router.refresh()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save tenant details.")
    } finally {
      setSaving(false)
    }
  }
  if (loading) return <p role="status" aria-live="polite" className="py-8 text-sm text-muted-foreground">Loading personal details…</p>

  return <div className="dashboard-page-enter space-y-5">
    <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
      <div className="relative flex flex-col gap-4 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">Tenant workspace</p>
          <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[36px]">Personal details</h1>
          <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
            Identity and contact information, kept separate from tenancy terms.
          </p>
        </div>
      </div>
    </section>
    {error ? <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div> : null}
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
        <div className="flex items-center gap-3"><span role="status" className="text-xs text-neutral-600">{saved ? "Changes saved" : ""}</span><Button type="submit" size="sm" disabled={saving}><Save className="mr-2 size-4"/>{saving ? "Saving…" : "Save details"}</Button></div>
      </div>
      </fieldset>
    </form>
  </div>
}
