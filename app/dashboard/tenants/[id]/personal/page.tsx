"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { Loader2, Save, ShieldCheck, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/dashboard/page-header"
import { createClient } from "@/lib/supabase/client"

type FormState = {
  tenant_type: string; first_name: string; middle_name: string; last_name: string
  legal_name: string; preferred_name: string; email: string; phone: string
  preferred_contact_method: string; preferred_language: string; date_of_birth: string
  nationality: string; emergency_contact_name: string; emergency_contact_phone: string; emergency_contact_email: string; postal_address: string; city: string; county: string; country: string
}

const emptyForm: FormState = {
  tenant_type: "individual", first_name: "", middle_name: "", last_name: "",
  legal_name: "", preferred_name: "", email: "", phone: "", preferred_contact_method: "",
  preferred_language: "", date_of_birth: "", nationality: "", emergency_contact_name: "", emergency_contact_phone: "", emergency_contact_email: "", postal_address: "",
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

  useEffect(() => {
    let active = true
    const load = async () => {
      const supabase = createClient()
      const { data, error: loadError } = await supabase.from("tenants")
        .select("tenant_type,first_name,middle_name,last_name,legal_name,preferred_name,email,phone,preferred_contact_method,preferred_language,date_of_birth,nationality,emergency_contact_name,emergency_contact_phone,emergency_contact_email,postal_address,city,county,country")
        .eq("id", params.id).maybeSingle()
      if (!active) return
      if (loadError) setError(loadError.message)
      else if (!data) setError("Tenant record not found.")
      else setForm({ ...emptyForm, ...Object.fromEntries(Object.entries(data).map(([k,v]) => [k, v == null ? "" : String(v)])) } as FormState)
      setLoading(false)
    }
    if (params.id) void load()
    return () => { active = false }
  }, [params.id])

  const set = (key: keyof FormState, value: string) => {
    setForm(current => ({ ...current, [key]: value }))
    setSaved(false)
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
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

  if (loading) return <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin"/>Loading personal details…</div>

  return <div className="space-y-5">
    <PageHeader eyebrow="Tenant workspace" title="Personal details" description="Identity and contact information, kept separate from tenancy terms." />
    {error ? <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div> : null}
    <form onSubmit={save} className="rounded-lg border border-border/70 bg-card px-4 sm:px-6">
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
      </Section>}
      <Section title="Contact channels" description="Primary contact details. Additional channels can be recorded separately as the contacts workflow is expanded.">
        <Field label="Email"><Input type="email" value={form.email} onChange={e=>set("email",e.target.value)} /></Field>
        <Field label="Phone"><Input value={form.phone} onChange={e=>set("phone",e.target.value)} /></Field>
        <Field label="Preferred contact method"><Select value={form.preferred_contact_method || "unset"} onValueChange={v=>set("preferred_contact_method",v==="unset"?"":v)}><SelectTrigger><SelectValue placeholder="Choose a channel"/></SelectTrigger><SelectContent><SelectItem value="unset">Not specified</SelectItem><SelectItem value="phone">Phone</SelectItem><SelectItem value="email">Email</SelectItem><SelectItem value="sms">SMS</SelectItem><SelectItem value="whatsapp">WhatsApp</SelectItem></SelectContent></Select></Field>
        <Field label="Preferred language"><Input value={form.preferred_language} onChange={e=>set("preferred_language",e.target.value)} placeholder="e.g. English, Kiswahili"/></Field>
      </Section>
      <Section title="Emergency contact" description="A person to contact when an urgent situation requires it. This person is not automatically a tenant or leaseholder.">
        <Field label="Contact name"><Input value={form.emergency_contact_name} onChange={e=>set("emergency_contact_name",e.target.value)} /></Field>
        <Field label="Phone"><Input value={form.emergency_contact_phone} onChange={e=>set("emergency_contact_phone",e.target.value)} /></Field>
        <Field label="Email (optional)"><Input type="email" value={form.emergency_contact_email} onChange={e=>set("emergency_contact_email",e.target.value)} /></Field>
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
    </form>
  </div>
}
