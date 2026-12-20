"use client"

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowLeft, ClipboardCopy, FilePlus2, Plus, RefreshCw, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { StatusPill } from "@/components/dashboard/status-pill"
import { formatDate } from "@/lib/utils"

type PermissionMap = Record<string, boolean>
type Application = {
  id: string
  application_reference: string
  status: string
  source: string
  property_id: string
  unit_id: string | null
  management_arrangement_id: string | null
  requested_move_in_date: string | null
  assigned_reviewer_id: string | null
  submitted_at: string | null
  decided_at: string | null
  decision_reason_code: string | null
  expires_at: string | null
  converted_at: string | null
  created_at: string
  property?: { name: string; address: string | null; city: string | null; county: string | null; country: string | null } | null
  unit?: { unit_code: string | null; name: string | null; status: string | null } | null
  permissions: PermissionMap
}
type SectionResult = { data: Array<Record<string, any>>; error: string | null; result?: Record<string, any> }

const APPLICANT_CONSENT_VERSION = "rental-applicant-consent-v1"

function label(value: string | null | undefined) {
  return (value || "—").replaceAll("_", " ")
}
function tone(status: string): "success" | "warning" | "danger" | "info" | "neutral" | "brand" {
  if (["converted", "offer_accepted", "accepted", "completed", "clear"].includes(status)) return "success"
  if (["information_required", "screening", "offer_pending", "pending", "in_progress"].includes(status)) return "warning"
  if (["rejected", "withdrawn", "offer_declined", "expired", "not_clear", "declined"].includes(status)) return "danger"
  if (["submitted", "in_review", "received"].includes(status)) return "info"
  return "neutral"
}
function money(value: unknown, currency = "KES") {
  const amount = Number(value)
  return Number.isFinite(amount) ? `${currency} ${amount.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"
}
async function fetchSection(url: string): Promise<SectionResult> {
  try {
    const response = await fetch(url, { cache: "no-store" })
    const result = await response.json()
    if (!response.ok) return { data: [], error: result.error || "This section is not available for your role." }
    return { data: Array.isArray(result.data) ? result.data : [], error: null, result }
  } catch {
    return { data: [], error: "This section could not be loaded." }
  }
}

export default function ApplicationWorkspacePage() {
  const params = useParams<{ id: string }>()
  const id = params.id
  const [application, setApplication] = useState<Application | null>(null)
  const [sections, setSections] = useState({
    applicants: [] as Array<Record<string, any>>,
    references: [] as Array<Record<string, any>>,
    screenings: [] as Array<Record<string, any>>,
    documents: [] as Array<Record<string, any>>,
    offers: [] as Array<Record<string, any>>,
    events: [] as Array<Record<string, any>>,
  })
  const [sectionErrors, setSectionErrors] = useState<Record<string, string | null>>({})
  const [financialTermsVisible, setFinancialTermsVisible] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rejectionReason, setRejectionReason] = useState("eligibility_not_met")

  const [showApplicantForm, setShowApplicantForm] = useState(false)
  const [applicantRole, setApplicantRole] = useState("primary")
  const [applicantKind, setApplicantKind] = useState("individual")
  const [applicantConsent, setApplicantConsent] = useState(false)
  const [identity, setIdentity] = useState<Record<string, string>>({})
  const [savingApplicant, setSavingApplicant] = useState(false)

  const [showOfferForm, setShowOfferForm] = useState(false)
  const [offerDraft, setOfferDraft] = useState({
    rent_amount: "",
    deposit_amount: "0",
    currency: "KES",
    lease_start_date: "",
    lease_end_date: "",
    expires_at: "",
    summary: "",
    special_conditions: "",
    payment_instructions: "",
    additional_terms: "",
  })
  const [savingOffer, setSavingOffer] = useState(false)
  const [newOfferUrl, setNewOfferUrl] = useState("")
  const [copyMessage, setCopyMessage] = useState("")

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/applications/${id}`, { cache: "no-store" })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Application could not be loaded.")
      const current = result as Application
      setApplication(current)

      const can = current.permissions || {}
      const [applicants, references, screenings, documents, offers, events] = await Promise.all([
        fetchSection(`/api/applications/${id}/applicants`),
        can.view_private_data || can.manage_references
          ? fetchSection(`/api/applications/${id}/references`)
          : Promise.resolve({ data: [], error: null } as SectionResult),
        can.review_screening
          ? fetchSection(`/api/applications/${id}/screenings`)
          : Promise.resolve({ data: [], error: null } as SectionResult),
        can.view_private_data || can.manage_documents
          ? fetchSection(`/api/applications/${id}/documents`)
          : Promise.resolve({ data: [], error: null } as SectionResult),
        can.view_financial_terms || can.manage_offers
          ? fetchSection(`/api/applications/${id}/offers`)
          : Promise.resolve({ data: [], error: null } as SectionResult),
        fetchSection(`/api/applications/${id}/events?page=1&page_size=50`),
      ])
      setSections({
        applicants: applicants.data,
        references: references.data,
        screenings: screenings.data,
        documents: documents.data,
        offers: offers.data,
        events: events.data,
      })
      setSectionErrors({
        applicants: applicants.error,
        references: references.error,
        screenings: screenings.error,
        documents: documents.error,
        offers: offers.error,
        events: events.error,
      })
      setFinancialTermsVisible(offers.result?.financial_terms_visible === true)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Application could not be loaded.")
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { void loadData() }, [loadData])

  const primaryApplicantExists = useMemo(
    () => sections.applicants.some((applicant) => applicant.applicant_role === "primary"),
    [sections.applicants],
  )

  async function transition(toStatus: string, reasonCode?: string) {
    setSaving(true)
    setError(null)
    try {
      const response = await fetch(`/api/applications/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to_status: toStatus, reason_code: reasonCode }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Application status could not be changed.")
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Application status could not be changed.")
    } finally {
      setSaving(false)
    }
  }

  async function addApplicant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const identityPayload = Object.fromEntries(Object.entries(identity).filter(([, value]) => value.trim()))
    if (!identityPayload.email && !identityPayload.phone) {
      setError("Add an email address or phone number for the applicant.")
      return
    }
    setSavingApplicant(true)
    try {
      const response = await fetch(`/api/applications/${id}/applicants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicant_role: applicantRole,
          applicant_kind: applicantKind,
          identity: identityPayload,
          consent: applicantConsent,
          consent_version: APPLICANT_CONSENT_VERSION,
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Applicant could not be added.")
      setIdentity({})
      setApplicantConsent(false)
      setApplicantRole("primary")
      setShowApplicantForm(false)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Applicant could not be added.")
    } finally {
      setSavingApplicant(false)
    }
  }

  async function issueOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSavingOffer(true)
    setError(null)
    try {
      const terms = {
        summary: offerDraft.summary,
        special_conditions: offerDraft.special_conditions,
        payment_instructions: offerDraft.payment_instructions,
        additional_terms: offerDraft.additional_terms,
      }
      const response = await fetch(`/api/applications/${id}/offers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rent_amount: Number(offerDraft.rent_amount),
          deposit_amount: Number(offerDraft.deposit_amount),
          currency: offerDraft.currency,
          lease_start_date: offerDraft.lease_start_date,
          lease_end_date: offerDraft.lease_end_date || null,
          expires_at: new Date(offerDraft.expires_at).toISOString(),
          terms,
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Offer could not be issued.")
      setNewOfferUrl(result.response_url || "")
      setShowOfferForm(false)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Offer could not be issued.")
    } finally {
      setSavingOffer(false)
    }
  }

  async function copyOfferLink() {
    try {
      await navigator.clipboard.writeText(newOfferUrl)
      setCopyMessage("Copied")
    } catch {
      setCopyMessage("Copy unavailable — select the link to copy it.")
    }
  }

  const fieldClass = "mt-1.5 h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
  const labelClass = "text-[11px] font-semibold text-foreground"

  if (loading && !application) {
    return <p role="status" className="py-10 text-sm text-muted-foreground">Loading application…</p>
  }
  if (!application) {
    return <div role="alert" className="border-y border-destructive/30 py-4 text-sm text-destructive">{error || "Application not found."}</div>
  }

  const permissions = application.permissions || {}
  const propertyLocation = [
    application.property?.address,
    application.property?.city,
    application.property?.county,
    application.property?.country,
  ].filter(Boolean).join(", ")
  const canIssueOffer = permissions.manage_offers &&
    ["in_review", "screening", "offer_pending"].includes(application.status) &&
    Boolean(application.unit_id)

  return (
    <div className="space-y-7">
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="relative flex flex-col gap-4 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <Link href="/dashboard/tenants/applications" className="inline-flex items-center gap-1.5 text-xs font-medium text-white/60 hover:text-white">
              <ArrowLeft className="size-3.5" /> Applications
            </Link>
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">Application</p>
            <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[36px]">{application.application_reference}</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              {[application.property?.name, application.unit?.unit_code ? `Unit ${application.unit.unit_code}` : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill tone={tone(application.status)} dot className="bg-white/10 text-white border-white/20">
              {label(application.status)}
            </StatusPill>
          </div>
        </div>
      </section>

      {error ? <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div> : null}

      <section className="flex flex-col gap-4 border-b border-border/70 pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xl font-semibold tracking-tight">{application.application_reference}</span>
            <StatusPill tone={tone(application.status)} dot>{label(application.status)}</StatusPill>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{propertyLocation || "Property address unavailable"}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {application.unit?.unit_code || application.unit?.name || "No unit selected"} · {label(application.source)} · Created {formatDate(application.created_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {permissions.make_decisions && application.status === "draft" ? (
            <Button size="sm" disabled={saving || !primaryApplicantExists} onClick={() => void transition("submitted")}>
              <Send className="size-3.5" />Submit application
            </Button>
          ) : null}
          {permissions.make_decisions && application.status === "submitted" ? (
            <Button size="sm" disabled={saving} onClick={() => void transition("in_review")}>Start review</Button>
          ) : null}
          {permissions.make_decisions && ["information_required", "screening"].includes(application.status) ? (
            <Button size="sm" disabled={saving} onClick={() => void transition("in_review")}>Return to review</Button>
          ) : null}
          {permissions.make_decisions && application.status === "in_review" ? (
            <>
              <Button size="sm" variant="outline" disabled={saving} onClick={() => void transition("information_required", "missing_information")}>Request information</Button>
              <Button size="sm" variant="outline" disabled={saving} onClick={() => void transition("screening", "screening_required")}>Start screening</Button>
            </>
          ) : null}
          {permissions.make_decisions && ["in_review", "screening"].includes(application.status) ? (
            <div className="flex items-center gap-1.5">
              <select aria-label="Rejection reason" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} className="h-8 rounded-md border border-border bg-background px-2 text-[11px]">
                <option value="eligibility_not_met">Eligibility not met</option>
                <option value="duplicate_application">Duplicate application</option>
                <option value="property_unavailable">Property unavailable</option>
                <option value="other">Other</option>
              </select>
              <Button size="sm" variant="destructive" disabled={saving} onClick={() => void transition("rejected", rejectionReason)}>Reject</Button>
            </div>
          ) : null}
          {permissions.make_decisions && ["draft", "submitted", "in_review", "information_required", "screening"].includes(application.status) ? (
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => void transition("withdrawn", "staff_withdrew")}>Withdraw</Button>
          ) : null}
        </div>
      </section>

      {application.status === "draft" && !primaryApplicantExists ? (
        <p className="text-xs text-warning">Add a primary applicant and record their consent before submitting this application.</p>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Applicants</h2>
          {application.status === "draft" && (permissions.view_private_data || permissions.make_decisions) ? (
            <Button size="sm" variant="outline" onClick={() => { setApplicantRole(primaryApplicantExists ? "co_applicant" : "primary"); setShowApplicantForm((value) => !value) }}><Plus className="size-3.5" />Add applicant</Button>
          ) : null}
        </div>
        {sectionErrors.applicants ? <p className="text-xs text-muted-foreground">{sectionErrors.applicants}</p> : null}
        {sections.applicants.length ? (
          <div className="overflow-x-auto border-y border-border/70">
            <table className="w-full min-w-[650px] text-left">
              <thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><th className="px-3 py-2.5">Applicant</th><th className="px-3 py-2.5">Role</th><th className="px-3 py-2.5">Consent</th><th className="px-3 py-2.5">Added</th></tr></thead>
              <tbody>{sections.applicants.map((applicant) => {
                const person = applicant.identity || {}
                const personName = person.legal_name || person.organisation_name || (applicant.consent_withdrawn_at ? "Consent withdrawn" : applicant.identity_unavailable ? "Private identity unavailable" : "Private details restricted")
                return <tr key={applicant.id} className="border-b border-border/50 last:border-0">
                  <td className="px-3 py-3"><p className="text-[13px] font-medium">{personName}</p><p className="mt-0.5 text-xs text-muted-foreground">{person.email || person.phone || label(applicant.applicant_kind)}</p></td>
                  <td className="px-3 py-3 text-xs capitalize">{label(applicant.applicant_role)}</td>
                  <td className="px-3 py-3"><StatusPill tone={applicant.consent_withdrawn_at ? "danger" : "success"}>{applicant.consent_withdrawn_at ? "Withdrawn" : "Recorded"}</StatusPill></td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">{formatDate(applicant.consented_at || applicant.created_at)}</td>
                </tr>
              })}</tbody>
            </table>
          </div>
        ) : <p className="border-y border-border/70 py-5 text-xs text-muted-foreground">No applicants have been added.</p>}

        {showApplicantForm ? (
          <form onSubmit={addApplicant} className="space-y-4 border-y border-border/70 py-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={labelClass}>Applicant role
                <select value={applicantRole} onChange={(event) => setApplicantRole(event.target.value)} className={fieldClass}>
                  {!primaryApplicantExists ? <option value="primary">Primary applicant</option> : null}<option value="co_applicant">Co-applicant</option><option value="guarantor">Guarantor</option>
                </select>
              </label>
              <label className={labelClass}>Applicant type
                <select value={applicantKind} onChange={(event) => { setApplicantKind(event.target.value); setIdentity({}) }} className={fieldClass}>
                  <option value="individual">Individual</option><option value="organisation">Organisation</option>
                </select>
              </label>
              <div className="flex items-end text-[11px] text-muted-foreground">Identity fields are encrypted before storage.</div>
            </div>
            {applicantKind === "individual" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["legal_name", "Legal name", true], ["preferred_name", "Preferred name", false],
                  ["email", "Email", false], ["phone", "Phone", false],
                  ["date_of_birth", "Date of birth", false], ["national_id", "National ID / passport", false],
                  ["residential_address", "Residential address", false], ["occupation", "Occupation", false],
                  ["employer", "Employer", false],
                ].map(([name, labelText, required]) => (
                  <label key={String(name)} className={labelClass}>{String(labelText)}
                    <input type={name === "date_of_birth" ? "date" : "text"} required={Boolean(required)} value={identity[String(name)] || ""} onChange={(event) => setIdentity((current) => ({ ...current, [String(name)]: event.target.value }))} className={fieldClass} />
                  </label>
                ))}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["organisation_name", "Organisation name", true], ["registration_number", "Registration number", false],
                  ["contact_person_name", "Contact person", false], ["email", "Email", false],
                  ["phone", "Phone", false], ["registered_address", "Registered address", false],
                ].map(([name, labelText, required]) => (
                  <label key={String(name)} className={labelClass}>{String(labelText)}
                    <input type="text" required={Boolean(required)} value={identity[String(name)] || ""} onChange={(event) => setIdentity((current) => ({ ...current, [String(name)]: event.target.value }))} className={fieldClass} />
                  </label>
                ))}
              </div>
            )}
            <label className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
              <input type="checkbox" checked={applicantConsent} onChange={(event) => setApplicantConsent(event.target.checked)} className="mt-0.5" />
              I confirm the applicant has consented to these details being collected and processed for this rental application.
            </label>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={savingApplicant || !applicantConsent}>{savingApplicant ? "Saving…" : "Save applicant"}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setShowApplicantForm(false)}>Cancel</Button>
            </div>
          </form>
        ) : null}
      </section>

      {permissions.view_private_data || permissions.manage_references ? (
      <section className="space-y-3">
        <h2 className="text-sm font-semibold">References</h2>
        
        {sectionErrors.references ? <p className="text-xs text-muted-foreground">{sectionErrors.references}</p> : null}
        {sections.references.length ? (
          <div className="overflow-x-auto border-y border-border/70">
            <table className="w-full min-w-[650px] text-left">
              <thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><th className="px-3 py-2.5">Referee</th><th className="px-3 py-2.5">Relationship</th><th className="px-3 py-2.5">Request</th><th className="px-3 py-2.5">Consent</th></tr></thead>
              <tbody>{sections.references.map((reference) => <tr key={reference.id} className="border-b border-border/50 last:border-0">
                <td className="px-3 py-3"><p className="text-[13px] font-medium">{reference.contact?.full_name || "Referee details restricted"}</p><p className="mt-0.5 text-xs text-muted-foreground">{reference.contact?.email || reference.contact?.phone || "—"}</p></td>
                <td className="px-3 py-3 text-xs">{reference.relationship}</td>
                <td className="px-3 py-3"><StatusPill tone={tone(reference.status)}>{label(reference.status)}</StatusPill></td>
                <td className="px-3 py-3"><StatusPill tone={reference.referee_consent_status === "granted" ? "success" : "neutral"}>{label(reference.referee_consent_status)}</StatusPill></td>
              </tr>)}</tbody>
            </table>
          </div>
        ) : <p className="border-y border-border/70 py-5 text-xs text-muted-foreground">No references recorded.</p>}
                
      </section>

      ) : null}

      {permissions.review_screening ? (
      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Screening</h2>
        
        {sectionErrors.screenings ? <p className="text-xs text-muted-foreground">{sectionErrors.screenings}</p> : null}
        {sections.screenings.length ? (
          <div className="overflow-x-auto border-y border-border/70">
            <table className="w-full min-w-[600px] text-left">
              <thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><th className="px-3 py-2.5">Check</th><th className="px-3 py-2.5">Method</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Result</th><th className="px-3 py-2.5">Consent</th></tr></thead>
              <tbody>{sections.screenings.map((screening) => <tr key={screening.id} className="border-b border-border/50 last:border-0">
                <td className="px-3 py-3 text-[13px]">{screening.screening_type}</td><td className="px-3 py-3 text-xs">{label(screening.method)}</td>
                <td className="px-3 py-3"><StatusPill tone={tone(screening.status)}>{label(screening.status)}</StatusPill></td>
                <td className="px-3 py-3 text-xs">{screening.result_classification ? label(screening.result_classification) : "—"}</td>
                <td className="px-3 py-3 text-xs">{screening.consent_withdrawn_at ? "Withdrawn" : "Recorded"}</td>
              </tr>)}</tbody>
            </table>
          </div>
        ) : <p className="border-y border-border/70 py-5 text-xs text-muted-foreground">No screening checks recorded.</p>}
                
      </section>

      ) : null}

      {permissions.view_private_data || permissions.manage_documents ? (
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">Documents</h2>
        <span className="text-[11px] text-muted-foreground">Private evidence</span></div>
        {sectionErrors.documents ? <p className="text-xs text-muted-foreground">{sectionErrors.documents}</p> : null}
        {sections.documents.length ? (
          <div className="overflow-x-auto border-y border-border/70">
            <table className="w-full min-w-[650px] text-left">
              <thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><th className="px-3 py-2.5">File</th><th className="px-3 py-2.5">Category</th><th className="px-3 py-2.5">Review</th><th className="px-3 py-2.5">Uploaded</th><th className="px-3 py-2.5">Size</th></tr></thead>
              <tbody>{sections.documents.map((document) => <tr key={document.id} className="border-b border-border/50 last:border-0">
                <td className="px-3 py-3 text-[13px] font-medium">{document.file_name}</td><td className="px-3 py-3 text-xs">{label(document.category)}</td>
                <td className="px-3 py-3"><StatusPill tone={tone(document.review_status)}>{label(document.review_status)}</StatusPill></td>
                <td className="px-3 py-3 text-xs text-muted-foreground">{formatDate(document.uploaded_at)}</td>
                <td className="px-3 py-3 text-xs tabular-nums text-muted-foreground">{Math.round(Number(document.file_size_bytes || 0) / 1024)} KB</td>
              </tr>)}</tbody>
            </table>
          </div>
        ) : <p className="border-y border-border/70 py-5 text-xs text-muted-foreground">No application documents uploaded.</p>}
                
      </section>

      ) : null}

      {permissions.view_financial_terms || permissions.manage_offers ? (
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Offers</h2>
        
          {canIssueOffer ? <Button size="sm" variant="outline" onClick={() => setShowOfferForm((value) => !value)}><FilePlus2 className="size-3.5" />Issue offer</Button> : null}
        </div>
        {sectionErrors.offers ? <p className="text-xs text-muted-foreground">{sectionErrors.offers}</p> : null}
        {newOfferUrl ? (
          <div className="space-y-2 border-y border-primary/30 bg-primary/5 px-3 py-3">
            <p className="text-xs font-semibold">Offer response link — copy and share with the applicant</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input readOnly value={newOfferUrl} className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-3 text-xs" onFocus={(event) => event.currentTarget.select()} />
              <Button type="button" size="sm" variant="outline" onClick={() => void copyOfferLink()}><ClipboardCopy className="size-3.5" />{copyMessage || "Copy link"}</Button>
            </div>
            <p className="text-[11px] text-muted-foreground">This one-time link is shown only once here. The applicant can accept or decline before expiry.</p>
          </div>
        ) : null}
        {sections.offers.length ? (
          <div className="overflow-x-auto border-y border-border/70">
            <table className="w-full min-w-[700px] text-left">
              <thead><tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><th className="px-3 py-2.5">Version</th><th className="px-3 py-2.5">Status</th>{financialTermsVisible ? <><th className="px-3 py-2.5">Rent</th><th className="px-3 py-2.5">Deposit</th></> : null}<th className="px-3 py-2.5">Issued</th><th className="px-3 py-2.5">Expires</th></tr></thead>
              <tbody>{sections.offers.map((offer) => <tr key={offer.id || offer.offer_id} className="border-b border-border/50 last:border-0">
                <td className="px-3 py-3 text-[13px] font-medium">v{offer.version}</td><td className="px-3 py-3"><StatusPill tone={tone(offer.status)}>{label(offer.status)}</StatusPill></td>
                {financialTermsVisible ? <><td className="px-3 py-3 text-xs tabular-nums">{money(offer.rent_amount, offer.currency)}</td><td className="px-3 py-3 text-xs tabular-nums">{money(offer.deposit_amount, offer.currency)}</td></> : null}
                <td className="px-3 py-3 text-xs text-muted-foreground">{formatDate(offer.issued_at)}</td><td className="px-3 py-3 text-xs text-muted-foreground">{formatDate(offer.expires_at)}</td>
              </tr>)}</tbody>
            </table>
          </div>
        ) : <p className="border-y border-border/70 py-5 text-xs text-muted-foreground">No offers have been issued.</p>}

        {showOfferForm ? (
          <form onSubmit={issueOffer} className="space-y-4 border-y border-border/70 py-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={labelClass}>Monthly rent
                <input type="number" min="0.01" step="0.01" required value={offerDraft.rent_amount} onChange={(event) => setOfferDraft((v) => ({ ...v, rent_amount: event.target.value }))} className={fieldClass} />
              </label>
              <label className={labelClass}>Security deposit
                <input type="number" min="0" step="0.01" required value={offerDraft.deposit_amount} onChange={(event) => setOfferDraft((v) => ({ ...v, deposit_amount: event.target.value }))} className={fieldClass} />
              </label>
              <label className={labelClass}>Currency
                <select value={offerDraft.currency} onChange={(event) => setOfferDraft((v) => ({ ...v, currency: event.target.value }))} className={fieldClass}>
                  <option value="KES">KES</option><option value="USD">USD</option><option value="GBP">GBP</option><option value="EUR">EUR</option>
                </select>
              </label>
              <label className={labelClass}>Lease starts
                <input type="date" required value={offerDraft.lease_start_date} onChange={(event) => setOfferDraft((v) => ({ ...v, lease_start_date: event.target.value }))} className={fieldClass} />
              </label>
              <label className={labelClass}>Lease ends <span className="font-normal text-muted-foreground">(optional)</span>
                <input type="date" value={offerDraft.lease_end_date} onChange={(event) => setOfferDraft((v) => ({ ...v, lease_end_date: event.target.value }))} className={fieldClass} />
              </label>
              <label className={labelClass}>Offer expires
                <input type="datetime-local" required value={offerDraft.expires_at} onChange={(event) => setOfferDraft((v) => ({ ...v, expires_at: event.target.value }))} className={fieldClass} />
              </label>
            </div>
            <label className={labelClass}>Offer summary
              <textarea required rows={3} value={offerDraft.summary} onChange={(event) => setOfferDraft((v) => ({ ...v, summary: event.target.value }))} className="mt-1.5 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Special conditions
                <textarea rows={3} value={offerDraft.special_conditions} onChange={(event) => setOfferDraft((v) => ({ ...v, special_conditions: event.target.value }))} className="mt-1.5 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
              </label>
              <label className={labelClass}>Payment instructions
                <textarea rows={3} value={offerDraft.payment_instructions} onChange={(event) => setOfferDraft((v) => ({ ...v, payment_instructions: event.target.value }))} className="mt-1.5 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
              </label>
            </div>
            <label className={labelClass}>Additional terms
              <textarea rows={3} value={offerDraft.additional_terms} onChange={(event) => setOfferDraft((v) => ({ ...v, additional_terms: event.target.value }))} className="mt-1.5 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
            </label>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={savingOffer}>{savingOffer ? "Issuing…" : "Issue offer"}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setShowOfferForm(false)}>Cancel</Button>
            </div>
            <p className="text-[11px] text-muted-foreground">The offer link is one-time. Secure offer storage must be configured before an offer can be issued.</p>
          </form>
        ) : null}
                
      </section>

      ) : null}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">Activity</h2><Button type="button" size="sm" variant="ghost" onClick={() => void loadData()} disabled={loading}><RefreshCw className="size-3.5" />Refresh</Button></div>
        {sectionErrors.events ? <p className="text-xs text-muted-foreground">{sectionErrors.events}</p> : null}
        {sections.events.length ? (
          <ol className="border-y border-border/70">
            {sections.events.map((event) => (
              <li key={event.id} className="flex flex-col gap-1 border-b border-border/50 px-3 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-[13px] font-medium">{label(event.event_type)}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {event.from_status && event.to_status ? `${label(event.from_status)} → ${label(event.to_status)}` : event.reason_code ? label(event.reason_code) : label(event.actor_type)}
                  </p>
                </div>
                <time className="text-[11px] tabular-nums text-muted-foreground">{formatDate(event.created_at)}</time>
              </li>
            ))}
          </ol>
        ) : <p className="border-y border-border/70 py-5 text-xs text-muted-foreground">No activity has been recorded.</p>}
      </section>
    </div>
  )
}
