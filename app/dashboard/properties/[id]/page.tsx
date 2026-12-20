"use client"

import type { ReactNode } from "react"
import { useEffect, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { Bath, Bed, Building2, Calendar, Loader2, MapPin, Pencil, Square, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { StatusPill, statusTone } from "@/components/dashboard/status-pill"
import { DeleteButton } from "@/components/delete-button"
import { PropertyPhotoGallery } from "@/components/property-photo-gallery"
import { PropertyManagementPanel } from "@/components/property-management-panel"
import { PropertyOwnershipTransferPanel } from "@/components/property-ownership-transfer-panel"
import { createClient } from "@/lib/supabase/client"
import { useApiData } from "@/lib/hooks/use-api-data"
import { apiFetch } from "@/lib/api/client"
import { formatCurrency, formatDate, tenantName } from "@/lib/utils"

function propertyTone(status?: string | null) {
  return status === "maintenance" ? "warning" : statusTone(status)
}

function initials(name: string) {
  const parts = name.split(" ").filter(Boolean)
  if (!parts.length) return "—"
  return parts.map((part) => part[0]).join("").slice(0, 2).toUpperCase()
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 py-2.5">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="text-right text-[13.5px] font-medium text-foreground">{children}</dd>
    </div>
  )
}

export default function PropertyPage() {
  const params = useParams<{ id: string }>()
  const [property, setProperty] = useState<any>(null)
  const { data: tenants = [] } = useApiData<any[]>(
    params?.id ? `/api/tenants?property_id=${params.id}&status=active` : null,
  )
  const [relationships, setRelationships] = useState<any[]>([])
  const [relationshipsError, setRelationshipsError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [canManageProperty, setCanManageProperty] = useState(false)
  const [canManageOwnershipTransfer, setCanManageOwnershipTransfer] = useState(false)

  useEffect(() => {
    if (!params?.id) return
    const fetchData = async () => {
      try {
        const supabase = createClient()
        const [propRes, tenantRows, relationshipsRes] = await Promise.all([
          supabase.from("properties").select("*").eq("id", params.id).maybeSingle(),
          apiFetch<any[]>(`/api/tenants?property_id=${encodeURIComponent(params.id)}&status=active`).catch(() => []),
          supabase.from("property_party_roles").select("id, role, ownership_percentage, management_scope, is_primary, contact:contacts(name, email, phone)").eq("property_id", params.id).order("created_at", { ascending: true }),
        ])
        if (!propRes.data) {
          setNotFound(true)
        } else {
          setProperty(propRes.data)
        }
        setRelationships(relationshipsRes.data || [])
        setRelationshipsError(relationshipsRes.error?.message ?? null)
      } catch (error) {
        console.error("[bower] fetch property error", error)
        setNotFound(true)
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [params?.id])

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Loading property
      </div>
    )
  }

  if (notFound || !property) {
    return (
      <Panel bodyClassName="p-0">
        <EmptyBlock
          icon={Building2}
          title="Property not found"
          description="It may have been removed, or the link is out of date."
          actionHref="/dashboard/properties"
          actionLabel="Back to properties"
        />
      </Panel>
    )
  }

  const rent = property.rent_amount ?? property.monthly_rent
  const size = property.size_sqft ?? property.square_feet

  return (
    <div className="dashboard-page-enter space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="relative flex flex-col gap-6 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">Property</p>
            <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[38px]">{property.name}</h1>
            <p className="mt-2.5 flex items-center gap-1.5 text-[13.5px] leading-6 text-white/65">
              <MapPin className="size-3.5 shrink-0" /> {property.address}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <StatusPill tone={propertyTone(property.status)} dot className="bg-white/10 text-white border-white/20">
                {property.status || "unknown"}
              </StatusPill>
              {canManageProperty ? (
                <>
                  <Button asChild size="sm" className="rounded-lg bg-white text-[#0a0a0a] hover:bg-white/90">
                    <Link href={`/dashboard/properties/${property.id}/edit`}>
                      <Pencil className="mr-1.5 size-3.5" /> Edit
                    </Link>
                  </Button>
                  <DeleteButton
                    endpoint={`/api/properties/${property.id}`}
                    resource="property"
                    redirectTo="/dashboard/properties"
                    className="rounded-lg bg-white/10 text-white hover:bg-white/20"
                  />
                </>
              ) : null}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-3 lg:min-w-[360px]">
            {[
              { label: "Type", value: (property.type || property.property_type || "—").toString() },
              { label: "Monthly rent", value: rent ? formatCurrency(rent) : "—" },
              { label: "Size", value: size ? `${Number(size).toLocaleString()} sqft` : "—" },
            ].map((metric) => (
              <div key={metric.label} className="bg-[#0a0a0a] px-4 py-3.5">
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/50">{metric.label}</dt>
                <dd className="mt-1.5 text-[16px] font-semibold leading-none tabular text-white">{metric.value}</dd>
              </div>
            ))}
          </div>
        </div>
      </section>
      <Panel title="People & legal relationships" description="Ownership and management.">
        {relationshipsError ? (
          <p className="text-sm text-destructive">Property relationships could not be loaded: {relationshipsError}</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-foreground">Legal ownership</p>
                <p className="text-xs text-muted-foreground">{property.ownership_status === "verified" ? "Declared owner shares total 100%." : "Owner details need completion."}</p>
              </div>
              <StatusPill tone={property.ownership_status === "verified" ? "success" : "warning"} dot>
                {property.ownership_status === "verified" ? "Shares complete" : "Shares incomplete"}
              </StatusPill>
            </div>
            {relationships.filter((item) => item.role === "owner").length ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {relationships.filter((item) => item.role === "owner").map((item) => {
                  const contact = Array.isArray(item.contact) ? item.contact[0] : item.contact
                  return (
                    <div key={item.id} className="rounded-xl border border-border/70 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-medium text-foreground">{contact?.name || "Unnamed legal owner"}</p>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">{item.ownership_percentage}%</span>
                      </div>
                      {contact?.email ? <p className="mt-1 text-xs text-muted-foreground">{contact.email}</p> : null}
                      {contact?.phone ? <p className="text-xs text-muted-foreground">{contact.phone}</p> : null}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
                <p className="text-sm text-foreground">No legal owner is recorded yet.</p>
                <p className="mt-1 text-xs text-muted-foreground">Add the legal owner to complete this record.</p>
              </div>
            )}
            {relationships.some((item) => item.role !== "owner") ? (
              <div className="border-t border-border/70 pt-3">
                <p className="mb-2 text-sm font-medium text-foreground">Management and agency contacts</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {relationships.filter((item) => item.role !== "owner").map((item) => {
                    const contact = Array.isArray(item.contact) ? item.contact[0] : item.contact
                    return (
                      <div key={item.id} className="rounded-xl border border-border/70 p-3">
                        <p className="font-medium text-foreground">{contact?.name || "Unnamed contact"}</p>
                        <p className="text-xs capitalize text-muted-foreground">{item.role}{item.management_scope ? ` · ${item.management_scope}` : ""}</p>
                        {contact?.email ? <p className="mt-1 text-xs text-muted-foreground">{contact.email}</p> : null}
                        {contact?.phone ? <p className="text-xs text-muted-foreground">{contact.phone}</p> : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : null}
            {canManageProperty ? <div className="flex justify-end">
              <Button asChild size="sm" variant="outline" className="rounded-lg bg-card">
                <Link href={`/dashboard/properties/${property.id}/edit`}>Edit relationships</Link>
              </Button>
            </div> : null}
          </div>
        )}
      </Panel>

      {canManageOwnershipTransfer ? <PropertyOwnershipTransferPanel propertyId={property.id} /> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Property details" description="Recorded facts for this property.">
          <dl className="divide-y divide-border/60">
            <Field label="Type">
              <span className="capitalize">{property.type || property.property_type || "—"}</span>
            </Field>
            {property.bedrooms != null ? (
              <Field label="Bedrooms">
                <span className="inline-flex items-center gap-1.5">
                  <Bed className="size-3.5 text-muted-foreground" /> {property.bedrooms}
                </span>
              </Field>
            ) : null}
            {property.bathrooms != null ? (
              <Field label="Bathrooms">
                <span className="inline-flex items-center gap-1.5">
                  <Bath className="size-3.5 text-muted-foreground" /> {property.bathrooms}
                </span>
              </Field>
            ) : null}
            {size ? (
              <Field label="Size">
                <span className="inline-flex items-center gap-1.5">
                  <Square className="size-3.5 text-muted-foreground" /> {Number(size).toLocaleString()} sqft
                </span>
              </Field>
            ) : null}
            {rent ? (
              <Field label="Monthly rent">
                <span className="tabular text-primary">{formatCurrency(rent)}</span>
              </Field>
            ) : null}
            {property.deposit_amount ? (
              <Field label="Security deposit">
                <span className="tabular">{formatCurrency(property.deposit_amount)}</span>
              </Field>
            ) : null}
            <Field label="Created">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="size-3.5 text-muted-foreground" /> {formatDate(property.created_at)}
              </span>
            </Field>
          </dl>
        </Panel>

        <Panel
          title="Current tenants"
          description={tenants.length > 0 ? `${tenants.length} active ${tenants.length === 1 ? "tenant" : "tenants"}` : "No active tenants"}
          bodyClassName={tenants.length > 0 ? undefined : "p-0"}
        >
          {tenants.length > 0 ? (
            <div className="space-y-2">
              {tenants.map((tenant: any) => (
                <div
                  key={tenant.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
                      {initials(tenantName(tenant))}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-medium text-foreground">{tenantName(tenant)}</p>
                      <p className="truncate text-xs text-muted-foreground">{tenant.email}{tenant.property_units?.unit_code ? ` · Unit ${tenant.property_units.unit_code}` : ""}</p>
                    </div>
                  </div>
                  <Button asChild variant="outline" size="sm" className="shrink-0 rounded-lg bg-card">
                    <Link href={`/dashboard/tenants/${tenant.id}`}>View</Link>
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <EmptyBlock
              icon={Users}
              title="No tenants assigned"
              description="Add a tenant and link them to this property to start tracking rent."
              actionHref="/dashboard/tenants/new"
              actionLabel="Add tenant"
            />
          )}
        </Panel>
      </div>

      {property.description || (property.amenities && property.amenities.length > 0) ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {property.description ? (
            <Panel title="Description">
              <p className="whitespace-pre-wrap text-[13.5px] leading-6 text-muted-foreground">{property.description}</p>
            </Panel>
          ) : null}

          {property.amenities && property.amenities.length > 0 ? (
            <Panel title="Amenities">
              <div className="flex flex-wrap gap-1.5">
                {property.amenities.map((amenity: string, index: number) => (
                  <span
                    key={index}
                    className="inline-flex items-center rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground"
                  >
                    {amenity}
                  </span>
                ))}
              </div>
            </Panel>
          ) : null}
        </div>
      ) : null}

      <PropertyManagementPanel propertyId={params.id} />

      <PropertyPhotoGallery propertyId={params.id} />
    </div>
  )
}
