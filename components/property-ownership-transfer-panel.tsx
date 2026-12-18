"use client"

import { useEffect, useMemo, useState, type FormEvent } from "react"
import { History, Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Panel } from "@/components/dashboard/panel"
import { apiFetch } from "@/lib/api/client"

type Contact = { id: string; name: string; role: string; email: string | null; phone: string | null; company: string | null; party_type: string }
type OwnerAllocation = { contact_id: string; ownership_percentage: number; is_primary: boolean }
type Transfer = {
  id: string
  effective_date: string
  reference: string | null
  reason: string
  notes: string | null
  previous_owners: OwnerAllocation[]
  new_owners: OwnerAllocation[]
  recorded_at: string
}
type OwnerDraft = { contact_id: string; ownership_percentage: string; is_primary: boolean }

export function PropertyOwnershipTransferPanel({ propertyId }: { propertyId: string }) {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const [owners, setOwners] = useState<OwnerDraft[]>([{ contact_id: "", ownership_percentage: "100", is_primary: true }])
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10))
  const [reason, setReason] = useState("")
  const [reference, setReference] = useState("")
  const [notes, setNotes] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [canTransfer, setCanTransfer] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    const [history, candidates] = await Promise.all([
      apiFetch<Transfer[]>(`/api/properties/${encodeURIComponent(propertyId)}/ownership-transfers`),
      apiFetch<Contact[]>(`/api/properties/${encodeURIComponent(propertyId)}/ownership-candidates`).catch(() => null),
    ])
    setTransfers(history)
    setContacts(candidates ?? [])
    setCanTransfer(candidates !== null)
  }

  useEffect(() => {
    let active = true
    Promise.all([
      apiFetch<Transfer[]>(`/api/properties/${encodeURIComponent(propertyId)}/ownership-transfers`),
      apiFetch<Contact[]>(`/api/properties/${encodeURIComponent(propertyId)}/ownership-candidates`).catch(() => null),
    ])
      .then(([history, candidates]) => {
        if (!active) return
        setTransfers(history)
        setContacts(candidates ?? [])
        setCanTransfer(candidates !== null)
      })
      .catch((requestError) => {
        if (active) setError(requestError instanceof Error ? requestError.message : "Could not load ownership history")
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [propertyId])

  const contactById = useMemo(() => new Map(contacts.map((contact) => [contact.id, contact])), [contacts])
  const shareTotal = owners.reduce((total, owner) => total + (Number(owner.ownership_percentage) || 0), 0)

  function updateOwner(index: number, patch: Partial<OwnerDraft>) {
    setOwners((previous) => previous.map((owner, current) => current === index ? { ...owner, ...patch } : owner))
  }

  function setPrimary(index: number) {
    setOwners((previous) => previous.map((owner, current) => ({ ...owner, is_primary: current === index })))
  }

  async function submitTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const selected = owners.filter((owner) => owner.contact_id)
    const ids = selected.map((owner) => owner.contact_id)
    const shares = selected.map((owner) => Number(owner.ownership_percentage))
    if (selected.length !== owners.length || selected.length === 0 || new Set(ids).size !== ids.length || shares.some((share) => !Number.isFinite(share) || share <= 0 || share > 100) || Math.round(shares.reduce((sum, share) => sum + share, 0) * 100) !== 10000) {
      setError("Select unique owners and allocate shares that total exactly 100%.")
      return
    }

    setSaving(true)
    try {
      await apiFetch(`/api/properties/${encodeURIComponent(propertyId)}/ownership-transfers`, {
        method: "POST",
        body: {
          effective_date: effectiveDate,
          reason,
          reference,
          notes,
          new_owners: selected.map((owner) => ({
            contact_id: owner.contact_id,
            ownership_percentage: Number(owner.ownership_percentage),
            is_primary: owner.is_primary,
          })),
        },
      })
      setReason("")
      setReference("")
      setNotes("")
      await refresh()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not record ownership transfer")
    } finally {
      setSaving(false)
    }
  }

  function ownerLabels(rows: OwnerAllocation[]) {
    return rows.map((owner) => `${contactById.get(owner.contact_id)?.name || "Former / linked owner"} · ${owner.ownership_percentage}%`).join("  •  ")
  }

  return (
    <Panel title="Ownership transfer history" description="Record legal ownership changes while preserving the property's leases, balances, agreements and operational links.">
      {error ? <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div> : null}
      {loading ? <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading ownership history</div> : (
        <div className="space-y-5">
          {transfers.length ? <div className="space-y-3">
            {transfers.map((transfer) => <div key={transfer.id} className="rounded-xl border border-border/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium"><History className="size-4 text-muted-foreground" />{transfer.reason}</div>
                <span className="text-xs text-muted-foreground">{transfer.effective_date}{transfer.reference ? ` · ${transfer.reference}` : ""}</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Previous: {ownerLabels(transfer.previous_owners ?? []) || "No prior owner snapshot"}</p>
              <p className="mt-1 text-xs text-foreground">New: {ownerLabels(transfer.new_owners ?? [])}</p>
              {transfer.notes ? <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{transfer.notes}</p> : null}
            </div>)}
          </div> : <p className="text-sm text-muted-foreground">No ownership transfers have been recorded for this property.</p>}

          {canTransfer ? <div className="border-t border-border/70 pt-4">
            <h3 className="text-sm font-semibold">Record a transfer</h3>
            <p className="mt-1 text-xs text-muted-foreground">Only the property owner or owning-company administrators/managers can record a legal ownership change.</p>
            <form onSubmit={submitTransfer} className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-xs text-muted-foreground">Effective date
                  <input type="date" required max={new Date().toISOString().slice(0, 10)} value={effectiveDate} onChange={(event) => setEffectiveDate(event.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground" />
                </label>
                <label className="space-y-1.5 text-xs text-muted-foreground">Reason
                  <input required maxLength={160} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Sale, inheritance, transfer…" className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground" />
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-muted-foreground">New legal owners</span>
                  <span className={Math.round(shareTotal * 100) === 10000 ? "text-xs font-semibold text-emerald-600" : "text-xs font-semibold text-amber-600"}>{shareTotal.toFixed(2)}% / 100%</span>
                </div>
                {owners.map((owner, index) => <div key={index} className="grid gap-2 rounded-lg border border-border/70 p-3 sm:grid-cols-[minmax(0,1fr)_110px_auto_auto] sm:items-end">
                  <label className="space-y-1.5 text-xs text-muted-foreground">Owner contact
                    <select required value={owner.contact_id} onChange={(event) => updateOwner(index, { contact_id: event.target.value })} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground">
                      <option value="">Select a contact</option>
                      {contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}{contact.company ? ` · ${contact.company}` : ""}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1.5 text-xs text-muted-foreground">Share %
                    <input required type="number" min="0.01" max="100" step="0.01" value={owner.ownership_percentage} onChange={(event) => updateOwner(index, { ownership_percentage: event.target.value })} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground" />
                  </label>
                  <label className="flex h-10 items-center gap-2 text-xs text-muted-foreground"><input type="radio" checked={owner.is_primary} onChange={() => setPrimary(index)} name="primary-owner" /> Primary</label>
                  <Button type="button" variant="ghost" size="icon" disabled={owners.length === 1} onClick={() => setOwners((previous) => previous.filter((_, current) => current !== index))} aria-label="Remove owner"><Trash2 className="size-4" /></Button>
                </div>)}
                <Button type="button" size="sm" variant="outline" onClick={() => setOwners((previous) => [...previous, { contact_id: "", ownership_percentage: "0", is_primary: false }])}><Plus className="mr-1 size-4" />Add owner</Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-xs text-muted-foreground">Transfer reference (optional)
                  <input maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground" />
                </label>
                <label className="space-y-1.5 text-xs text-muted-foreground">Notes (optional)
                  <textarea rows={2} maxLength={4000} value={notes} onChange={(event) => setNotes(event.target.value)} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground" />
                </label>
              </div>
              <div className="flex justify-end">
                <Button type="submit" disabled={saving || !contacts.length || Math.round(shareTotal * 100) !== 10000}>{saving ? "Recording…" : "Record ownership transfer"}</Button>
              </div>
            </form>
          </div> : <p className="border-t border-border/70 pt-4 text-xs text-muted-foreground">Ownership transfer controls are limited to the property owner and owning-company administrators/managers.</p>}
        </div>
      )}
    </Panel>
  )
}
