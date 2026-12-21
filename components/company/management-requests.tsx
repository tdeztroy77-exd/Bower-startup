"use client"

import { useCallback, useEffect, useState } from "react"
import { apiFetch } from "@/lib/api/client"

const SERVICES = [
  ["leasing", "Leasing"],
  ["rent_collection", "Rent collection"],
  ["tenant_relations", "Tenant relations"],
  ["maintenance", "Maintenance"],
  ["inspections", "Inspections"],
  ["accounting", "Accounting"],
  ["compliance", "Compliance"],
  ["marketing", "Marketing"],
  ["renewals", "Renewals"],
  ["reporting", "Reporting"],
] as const

type ManagementRequest = {
  id: string
  property_id: string
  agreement_reference: string | null
  service_scope: string[]
  fee_model: string
  fee_percentage: number | null
  fixed_fee_amount: number | null
  per_unit_fee_amount: number | null
  currency: string
  billing_frequency: string
  effective_from: string
  effective_to: string | null
  status: string
  notes: string | null
  workspace_approved_at: string | null
  can_withdraw: boolean
  created_at: string
}

const inputClass = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
const labelClass = "mb-1.5 block text-xs font-medium text-muted-foreground"

function feeLabel(row: ManagementRequest) {
  if (row.fee_model === "percentage") return `${row.fee_percentage}%`
  if (row.fee_model === "fixed") return `${row.currency} ${row.fixed_fee_amount}`
  if (row.fee_model === "hybrid") return `${row.fee_percentage}% + ${row.currency} ${row.fixed_fee_amount}`
  if (row.fee_model === "per_unit") return `${row.currency} ${row.per_unit_fee_amount} / unit`
  return "No fee recorded"
}

export function CompanyManagementRequests({ canRequest }: { canRequest: boolean }) {
  const [requests, setRequests] = useState<ManagementRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [form, setForm] = useState({
    property_id: "",
    unit_id: "",
    agreement_reference: "",
    service_scope: [] as string[],
    fee_model: "none",
    fee_percentage: "",
    fixed_fee_amount: "",
    per_unit_fee_amount: "",
    currency: "KES",
    billing_frequency: "monthly",
    effective_from: new Date().toISOString().slice(0, 10),
    effective_to: "",
    notes: "",
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const rows = await apiFetch<ManagementRequest[]>("/api/company/management-requests")
      setRequests(Array.isArray(rows) ? rows : [])
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load management requests")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const toggleService = (service: string) => {
    setForm((current) => ({
      ...current,
      service_scope: current.service_scope.includes(service)
        ? current.service_scope.filter((item) => item !== service)
        : [...current.service_scope, service],
    }))
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      await apiFetch("/api/company/management-requests", {
        method: "POST",
        body: {
          ...form,
          unit_id: form.unit_id || null,
          effective_to: form.effective_to || null,
          fee_percentage: form.fee_percentage || null,
          fixed_fee_amount: form.fixed_fee_amount || null,
          per_unit_fee_amount: form.per_unit_fee_amount || null,
        },
      })
      setForm((current) => ({
        ...current,
        property_id: "",
        unit_id: "",
        agreement_reference: "",
        service_scope: [],
        fee_model: "none",
        fee_percentage: "",
        fixed_fee_amount: "",
        per_unit_fee_amount: "",
        effective_to: "",
        notes: "",
      }))
      setNotice("Request sent. The property workspace must approve it before your company receives access.")
      await load()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not send management request")
    } finally {
      setSaving(false)
    }
  }

  const withdraw = async (requestId: string) => {
    setError(null)
    setNotice(null)
    try {
      await apiFetch(`/api/company/management-requests/${requestId}`, { method: "DELETE" })
      setNotice("Pending request withdrawn.")
      await load()
    } catch (withdrawError) {
      setError(withdrawError instanceof Error ? withdrawError.message : "Could not withdraw request")
    }
  }

  return (
    <div className="space-y-5">
      {error ? <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div> : null}
      {notice ? <div role="status" className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">{notice}</div> : null}

      {canRequest ? (
        <section className="border-b border-border/60 bg-transparent p-4">
          <div className="mb-4">
            <h2 className="font-semibold text-foreground">Request to manage a property</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Enter the property ID shared by its operating workspace. This request does not grant property access until approved.
            </p>
          </div>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label><span className={labelClass}>Property ID *</span><input required className={inputClass} value={form.property_id} onChange={(event) => setForm({ ...form, property_id: event.target.value })} placeholder="Paste the property UUID" /></label>
              <label><span className={labelClass}>Unit ID (optional)</span><input className={inputClass} value={form.unit_id} onChange={(event) => setForm({ ...form, unit_id: event.target.value })} placeholder="Leave blank for whole property" /></label>
              <label><span className={labelClass}>Agreement reference</span><input className={inputClass} value={form.agreement_reference} onChange={(event) => setForm({ ...form, agreement_reference: event.target.value })} placeholder="Your internal reference" /></label>
              <label><span className={labelClass}>Currency</span><input className={inputClass} maxLength={3} value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value.toUpperCase() })} /></label>
            </div>

            <fieldset className="rounded-lg border border-border p-3">
              <legend className="px-1 text-xs font-semibold text-foreground">Requested services</legend>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {SERVICES.map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2 text-xs text-foreground">
                    <input type="checkbox" checked={form.service_scope.includes(value)} onChange={() => toggleService(value)} className="size-4 rounded border-input" />
                    {label}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">No services selected means full-service scope.</p>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label><span className={labelClass}>Fee model</span><select className={inputClass} value={form.fee_model} onChange={(event) => setForm({ ...form, fee_model: event.target.value })}><option value="none">No fee recorded</option><option value="percentage">Percentage</option><option value="fixed">Fixed</option><option value="hybrid">Percentage + fixed</option><option value="per_unit">Per unit</option></select></label>
              {(form.fee_model === "percentage" || form.fee_model === "hybrid") ? <label><span className={labelClass}>Fee percentage *</span><input required type="number" min="0.01" max="100" step="0.01" className={inputClass} value={form.fee_percentage} onChange={(event) => setForm({ ...form, fee_percentage: event.target.value })} /></label> : null}
              {(form.fee_model === "fixed" || form.fee_model === "hybrid") ? <label><span className={labelClass}>Fixed fee *</span><input required type="number" min="0.01" step="0.01" className={inputClass} value={form.fixed_fee_amount} onChange={(event) => setForm({ ...form, fixed_fee_amount: event.target.value })} /></label> : null}
              {form.fee_model === "per_unit" ? <label><span className={labelClass}>Fee per unit *</span><input required type="number" min="0.01" step="0.01" className={inputClass} value={form.per_unit_fee_amount} onChange={(event) => setForm({ ...form, per_unit_fee_amount: event.target.value })} /></label> : null}
              <label><span className={labelClass}>Billing frequency</span><select className={inputClass} value={form.billing_frequency} onChange={(event) => setForm({ ...form, billing_frequency: event.target.value })}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annually">Annually</option><option value="one_off">One-off</option></select></label>
              <label><span className={labelClass}>Effective from *</span><input required type="date" className={inputClass} value={form.effective_from} onChange={(event) => setForm({ ...form, effective_from: event.target.value })} /></label>
              <label><span className={labelClass}>Effective to</span><input type="date" className={inputClass} value={form.effective_to} onChange={(event) => setForm({ ...form, effective_to: event.target.value })} /></label>
            </div>
            <label className="block"><span className={labelClass}>Notes</span><textarea className="min-h-20 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
            <button disabled={saving} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50">{saving ? "Sending…" : "Send management request"}</button>
          </form>
        </section>
      ) : null}

      <section className="border-b border-border/60 bg-transparent">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="font-semibold text-foreground">Company management requests</h2>
          <span className="text-xs text-muted-foreground">{requests.length} records</span>
        </div>
        <div className="divide-y divide-border">
          {loading ? <p className="px-4 py-6 text-sm text-muted-foreground">Loading requests…</p> : requests.length ? requests.map((request) => (
            <article key={request.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-4">
              <div className="min-w-0">
                <p className="font-medium text-foreground">Property {request.property_id}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {request.agreement_reference || "No reference"} · {request.service_scope.length ? request.service_scope.join(", ").replaceAll("_", " ") : "Full-service"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {feeLabel(request)} · {request.effective_from}{request.effective_to ? ` to ${request.effective_to}` : " · open-ended"}
                </p>
                {request.workspace_approved_at ? <p className="mt-1 text-xs text-muted-foreground">Property workspace decision recorded.</p> : null}
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-muted px-2 py-1 text-xs capitalize">{request.status}</span>
                {request.can_withdraw ? <button type="button" onClick={() => void withdraw(request.id)} className="text-xs font-medium text-destructive underline-offset-2 hover:underline">Withdraw</button> : null}
              </div>
            </article>
          )) : <p className="px-4 py-6 text-sm text-muted-foreground">No management requests yet.</p>}
        </div>
      </section>
    </div>
  )
}
