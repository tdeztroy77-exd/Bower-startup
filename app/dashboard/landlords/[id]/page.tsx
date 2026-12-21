"use client"

import Link from "next/link"
import { useParams, useSearchParams } from "next/navigation"
import { useEffect, useState } from "react"
import { ArrowLeft, Building2, ClipboardList, Loader2, Wrench } from "lucide-react"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { apiFetch } from "@/lib/api/client"

type LandlordProfile = {
  source: "property" | "company"
  owner: {
    id: string
    name: string
    email?: string | null
    phone?: string | null
    role?: string | null
    status?: string | null
    party_type?: string | null
    contactRole?: string | null
  }
  properties: Array<{
    id: string
    name: string
    address?: string
    city?: string
    county?: string
    type?: string
    status?: string
    ownership_status?: string
    ownership_percentage?: number
    property_units?: Array<{ id: string; unit_code: string; status: string }>
    property_management_arrangements?: Array<{
      id: string
      unit_id: string | null
      agreement_reference: string | null
      service_scope: string[]
      fee_model: string
      fee_percentage: number | null
      fixed_fee_amount: number | null
      per_unit_fee_amount: number | null
      currency: string
      billing_frequency: string
      agreement_document_id: string | null
      status: string
      effective_from: string
      effective_to: string | null
      company?: { id: string; name: string } | null
    }>
  }>
  ownershipRelationships?: Array<{
    id: string
    ownership_percentage: number | null
    is_primary: boolean
    property: { id: string; name: string } | null
  }>
  assignments?: Array<{ id: string; member_id: string; role: string; note: string | null }>
  tasks: Array<{ id: string; title: string; status: string; priority: string; due_at: string | null; property_id: string | null }>
  channels?: Array<{ id: string; name: string; kind: string; is_archived: boolean }>
  maintenance: Array<{ id: string; title: string; category: string; status: string | null; priority: string | null; property_id: string; unit_id: string | null; responsibility: string | null }>
  portfolios?: Array<{ id: string; name: string; company_id: string | null; status: string; property_id: string }>
  relatedCounts?: { tenants: number; rentPayments: number; expenses: number; documents: number }
}

export default function LandlordProfilePage() {
  const params = useParams<{ id: string }>()
  const searchParams = useSearchParams()
  const source = searchParams.get("source")
  const [profile, setProfile] = useState<LandlordProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    if (source !== "property" && source !== "company") {
      setError("This landlord link is missing its record type.")
      setLoading(false)
      return
    }
    apiFetch<LandlordProfile>(`/api/landlords/${encodeURIComponent(params.id)}?source=${source}`)
      .then((result) => { if (active) setProfile(result) })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "Could not load landlord profile") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [params.id, source])

  if (loading) return <div className="flex items-center justify-center gap-2 border-b border-border/60 bg-transparent py-16 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading landlord profile</div>
  if (error || !profile) return <div className="space-y-4"><Link href="/dashboard/landlords" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Back to landlords</Link><div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error || "Landlord profile not found"}</div></div>

  const owner = profile.owner
  const properties = profile.properties ?? []
  const tasks = profile.tasks ?? []
  const maintenance = profile.maintenance ?? []
  const propertyById = new Map(properties.map((property) => [property.id, property]))

  return (
    <div className="space-y-5">
      <Link href="/dashboard/landlords" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Back to landlords</Link>
      <PageHeader
        eyebrow={profile.source === "company" ? "Company-managed relationship" : "Legal owner profile"}
        title={owner.name}
        description={[owner.email, owner.phone].filter(Boolean).join(" · ") || "Owner identity and connected property relationships"}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="border-b border-border/60 bg-transparent p-4"><p className="text-sm text-muted-foreground">Connected properties</p><p className="mt-1 text-2xl font-semibold tabular-nums">{properties.length}</p></div>
        <div className="border-b border-border/60 bg-transparent p-4"><p className="text-sm text-muted-foreground">Open tasks</p><p className="mt-1 text-2xl font-semibold tabular-nums">{tasks.filter((task) => !["done", "completed", "cancelled"].includes(task.status.toLowerCase())).length}</p></div>
        <div className="border-b border-border/60 bg-transparent p-4"><p className="text-sm text-muted-foreground">Maintenance records</p><p className="mt-1 text-2xl font-semibold tabular-nums">{maintenance.length}</p></div>
      </div>

      <p className="text-xs text-muted-foreground">Operational and financial counts include only records exposed by your existing property-service permissions. Legal ownership alone does not grant access to tenant or accounting details.</p>
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
        <div className="border-b border-border/60 bg-transparent p-3"><p className="text-xs text-muted-foreground">Visible tenant records</p><p className="mt-1 text-xl font-semibold tabular-nums">{profile.relatedCounts?.tenants ?? 0}</p></div>
        <div className="border-b border-border/60 bg-transparent p-3"><p className="text-xs text-muted-foreground">Visible rent payment records</p><p className="mt-1 text-xl font-semibold tabular-nums">{profile.relatedCounts?.rentPayments ?? 0}</p></div>
        <div className="border-b border-border/60 bg-transparent p-3"><p className="text-xs text-muted-foreground">Visible expense records</p><p className="mt-1 text-xl font-semibold tabular-nums">{profile.relatedCounts?.expenses ?? 0}</p></div>
        <div className="border-b border-border/60 bg-transparent p-3"><p className="text-xs text-muted-foreground">Visible documents</p><p className="mt-1 text-xl font-semibold tabular-nums">{profile.relatedCounts?.documents ?? 0}</p></div>
      </div>

      <Panel title="Properties & ownership" description="Legal ownership links and property-level operations.">
        {properties.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No property relationships are currently linked.</p> : (
          <div className="divide-y divide-border">
            {properties.map((property) => (
              <div key={property.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3"><Building2 className="mt-0.5 size-4 text-muted-foreground" /><div><Link href={`/dashboard/properties/${property.id}`} className="font-medium text-foreground hover:text-primary">{property.name}</Link><p className="text-sm text-muted-foreground">{[property.address, property.city, property.county].filter(Boolean).join(", ")}</p><p className="mt-1 text-xs text-muted-foreground">{property.type || "Property"} · {property.status || "Status unavailable"} · {property.property_units?.length ?? 0} units</p></div></div>
                {property.ownership_percentage !== undefined && <span className="text-sm font-medium tabular-nums">{property.ownership_percentage}% ownership</span>}
              </div>
            ))}
          </div>
        )}
      </Panel>

      {profile.ownershipRelationships?.length ? <Panel title="Ownership history & shares" description="Current legal-owner relationship records.">
        <div className="divide-y divide-border">{profile.ownershipRelationships.map((relationship) => <div key={relationship.id} className="flex items-center justify-between gap-3 p-3 text-sm"><span>{relationship.property?.name || "Property relationship"}{relationship.is_primary ? " · Primary owner" : ""}</span><strong className="tabular-nums">{relationship.ownership_percentage ?? "—"}%</strong></div>)}</div>
      </Panel> : null}

      <Panel title="Portfolio memberships" description="Portfolio groupings are separate from legal ownership and management agreements.">
        {profile.portfolios?.length ? <div className="divide-y divide-border">{profile.portfolios.map((portfolio, index) => <div key={`${portfolio.id}-${portfolio.property_id}-${index}`} className="flex items-center justify-between gap-3 p-3 text-sm"><span className="font-medium">{portfolio.name}</span><span className="text-xs text-muted-foreground">{portfolio.status}</span></div>)}</div> : <div className="p-3 text-sm text-muted-foreground">No portfolio memberships are linked yet. <Link href="/dashboard/portfolios" className="font-medium text-primary hover:underline">Manage portfolios</Link></div>}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Management arrangements" description="Companies, service scopes, fee terms and agreements attached to these properties or units.">
          {properties.flatMap((property) => (property.property_management_arrangements ?? []).map((agreement) => ({ ...agreement, propertyName: property.name, unitCode: property.property_units?.find((unit) => unit.id === agreement.unit_id)?.unit_code }))).length === 0
            ? <p className="p-4 text-sm text-muted-foreground">No management arrangements linked to these properties.</p>
            : <div className="divide-y divide-border">{properties.flatMap((property) => (property.property_management_arrangements ?? []).map((agreement) => {
              const unitCode = property.property_units?.find((unit) => unit.id === agreement.unit_id)?.unit_code
              const feeTerms = [
                agreement.fee_percentage != null ? `${agreement.fee_percentage}%` : null,
                agreement.fixed_fee_amount != null ? `${agreement.currency} ${agreement.fixed_fee_amount.toLocaleString()}` : null,
                agreement.per_unit_fee_amount != null ? `${agreement.currency} ${agreement.per_unit_fee_amount.toLocaleString()} per unit` : null,
              ].filter(Boolean).join(" + ")
              return <div key={agreement.id} className="p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{agreement.company?.name || "Management company"}</p><span className="text-xs text-muted-foreground">{agreement.status}</span></div>
                <p className="text-sm text-muted-foreground">{property.name}{agreement.unit_id ? ` · Unit ${unitCode || "linked"}` : " · Whole property"} · {(agreement.service_scope ?? []).join(", ")}</p>
                <p className="mt-1 text-xs text-muted-foreground">Fee: {agreement.fee_model.replaceAll("_", " ")}{feeTerms ? ` · ${feeTerms}` : ""} · {agreement.billing_frequency}</p>
                <p className="text-xs text-muted-foreground">{agreement.effective_from}{agreement.effective_to ? ` – ${agreement.effective_to}` : " – ongoing"}{agreement.agreement_reference ? ` · Ref ${agreement.agreement_reference}` : ""}{agreement.agreement_document_id ? " · Agreement document attached" : ""}</p>
              </div>
            }))}</div>}
        </Panel>
        <Panel title="Team assignments & channels" description="Company-side responsibility for this landlord.">
          {profile.assignments?.length || profile.channels?.length ? <div className="divide-y divide-border">
            {(profile.assignments ?? []).map((assignment) => <div key={assignment.id} className="p-3 text-sm"><p className="font-medium">{assignment.role}</p><p className="text-xs text-muted-foreground">Assigned member: {assignment.member_id}</p>{assignment.note ? <p className="mt-1 text-xs text-muted-foreground">{assignment.note}</p> : null}</div>)}
            {(profile.channels ?? []).map((channel) => <div key={channel.id} className="flex items-center justify-between p-3 text-sm"><span>{channel.name}</span><span className="text-xs text-muted-foreground">{channel.is_archived ? "Archived" : channel.kind}</span></div>)}
          </div> : <p className="p-4 text-sm text-muted-foreground">No team assignments or landlord channels yet.</p>}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Tasks" description="Work items attached to this landlord or their properties.">
          {tasks.length ? <div className="divide-y divide-border">{tasks.map((task) => {
            const property = task.property_id ? propertyById.get(task.property_id) : null
            return <div key={task.id} className="flex items-center gap-3 p-3"><ClipboardList className="size-4 text-muted-foreground" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{task.title}</p><p className="text-xs text-muted-foreground">{task.status} · {task.priority}{task.due_at ? ` · Due ${new Date(task.due_at).toLocaleDateString()}` : ""}</p>{property ? <Link href={`/dashboard/properties/${property.id}`} className="mt-1 inline-block text-xs text-primary hover:underline">{property.name}</Link> : null}</div></div>
          })}</div> : <p className="p-4 text-sm text-muted-foreground">No tasks linked.</p>}
        </Panel>
        <Panel title="Maintenance" description="Maintenance activity across the owner's properties and units.">
          {maintenance.length ? <div className="divide-y divide-border">{maintenance.map((item) => {
            const property = propertyById.get(item.property_id)
            const unit = property?.property_units?.find((candidate) => candidate.id === item.unit_id)
            return <div key={item.id} className="flex items-center gap-3 p-3"><Wrench className="size-4 text-muted-foreground" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{item.title}</p><p className="text-xs text-muted-foreground">{item.category} · {item.status || "Unspecified"} · {item.responsibility || "Unassigned"}{unit ? ` · Unit ${unit.unit_code}` : ""}</p>{property ? <Link href={`/dashboard/properties/${property.id}`} className="mt-1 inline-block text-xs text-primary hover:underline">{property.name}</Link> : null}</div></div>
          })}</div> : <p className="p-4 text-sm text-muted-foreground">No maintenance records linked.</p>}
        </Panel>
      </div>
    </div>
  )
}
