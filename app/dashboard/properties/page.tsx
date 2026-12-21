"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Bath, Bed, Building2, Grid2x2, List, MapPin, Plus, Search, Square } from "lucide-react"
import { Button } from "@/components/ui/button"
import { StatusPill, statusTone } from "@/components/dashboard/status-pill"
import { SearchInput } from "@/components/search-input"
import { formatKenyaCurrency } from "@/lib/utils"

import { cn } from "@/lib/utils"

type ViewMode = "grid" | "list"

function propertyTone(status?: string | null) {
  return status === "maintenance" ? "warning" : statusTone(status)
}

function shareLabel(part: number, total: number): string {
  if (total <= 0) return "—"
  if (part <= 0) return "0%"
  const percent = Math.round((part / total) * 100)
  return percent === 0 ? "less than 1%" : `${percent}%`
}

export default function PropertiesPage() {
  const [properties, setProperties] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [view, setView] = useState<ViewMode>("list")

  useEffect(() => {
    const fetchProperties = async () => {
      try {
        const res = await fetch("/api/properties", { cache: "no-store" })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || "Failed to load properties")
        const withCover = (Array.isArray(data) ? data : []).map((p: any) => ({
          ...p,
          cover_url: null,
        }))
        setProperties(withCover)
      } catch (err: any) {
        console.error("[bower] fetch properties error", err)
        setError(err.message || "Failed to load properties")
      } finally {
        setLoading(false)
      }
    }
    fetchProperties()
  }, [])

  const filtered = query.trim()
    ? properties.filter((p) => {
        const q = query.toLowerCase()
        return (
          p.name?.toLowerCase().includes(q) ||
          p.address?.toLowerCase().includes(q) ||
          p.city?.toLowerCase().includes(q) ||
          p.county?.toLowerCase().includes(q) ||
          p.type?.toLowerCase().includes(q)
        )
      })
    : properties

  const rentFor = (property: any) => property.rent_amount ?? property.monthly_rent
  const total = properties.length
  const occupied = properties.filter((p) => p.status === "occupied").length
  const available = properties.filter((p) => p.status === "vacant" || p.status === "available").length
  const other = Math.max(0, total - occupied - available)
  const rentRoll = properties.reduce((sum, p) => sum + (Number(rentFor(p)) || 0), 0)
  const occupancyLabel = shareLabel(occupied, total)

  return (
    <div className="dashboard-page-enter space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[34px]">Properties</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="rounded-lg bg-transparent">
            <Link href="/dashboard/properties/map">
              <MapPin className="mr-1.5 size-4" /> View map
            </Link>
          </Button>
          <Button asChild size="sm" className="rounded-lg">
            <Link href="/dashboard/properties/new">
              <Plus className="mr-1.5 size-4" /> Add property
            </Link>
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/70 sm:grid-cols-4">
        {[
          { label: "Properties", value: loading ? "—" : total },
          { label: "Occupied", value: loading ? "—" : occupied },
          { label: "Vacant", value: loading ? "—" : available },
          { label: "Rent roll", value: loading ? "—" : formatKenyaCurrency(rentRoll) },
        ].map((metric) => (
          <div key={metric.label} className="bg-card px-4 py-3.5">
            <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{metric.label}</dt>
            <dd className="mt-1.5 text-[20px] font-semibold leading-none tabular text-foreground">{metric.value}</dd>
          </div>
        ))}
      </dl>

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 border-b border-border/60 bg-transparent px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput value={query} onChange={setQuery} placeholder="Search name, address, city or type…" className="w-full sm:w-[320px]" />
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{filtered.length} shown</span>
          <div className="inline-flex items-center rounded-lg border border-border/70 bg-muted/40 p-0.5" role="group" aria-label="View mode">
            <button
              type="button"
              aria-pressed={view === "grid"}
              onClick={() => setView("grid")}
              className={cn("grid size-8 place-items-center rounded-md transition-colors", view === "grid" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              <Grid2x2 className="size-4" />
            </button>
            <button
              type="button"
              aria-pressed={view === "list"}
              onClick={() => setView("list")}
              className={cn("grid size-8 place-items-center rounded-md transition-colors", view === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              <List className="size-4" />
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        view === "grid" ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="overflow-hidden border-b border-border/60 bg-transparent">
                <div className="aspect-[16/10] animate-pulse bg-muted" />
                <div className="space-y-2 p-4">
                  <div className="h-3 w-2/3 animate-pulse rounded-full bg-muted" />
                  <div className="h-2.5 w-1/2 animate-pulse rounded-full bg-muted/70" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-hidden border-b border-border/60 bg-transparent">
            <div className="divide-y divide-border/60">
              {Array.from({ length: 5 }).map((_, index) => (
                <div key={index} className="flex items-center gap-4 px-5 py-4">
                  <div className="size-10 shrink-0 animate-pulse rounded-xl bg-muted/70" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="h-3 w-1/3 animate-pulse rounded-full bg-muted" />
                    <div className="h-2.5 w-1/4 animate-pulse rounded-full bg-muted/70" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      ) : filtered.length === 0 ? (
        <div className="border-b border-dashed border-border/60 bg-transparent px-6 py-12 text-center">
          <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <Building2 className="size-5" strokeWidth={1.8} />
          </span>
          <p className="mt-3 text-sm font-semibold text-foreground">
            {properties.length === 0 ? "No properties yet" : "No matching properties"}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] leading-5 text-muted-foreground">
            {properties.length === 0
              ? "Add your first rental property to track tenants, rent and maintenance in one place."
              : "Try another name, address, city or type."}
          </p>
          {properties.length === 0 ? (
            <Button asChild size="sm" className="mt-4 rounded-lg">
              <Link href="/dashboard/properties/new"><Plus className="mr-1.5 size-4" />Add your first property</Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="mt-4 rounded-lg bg-transparent" onClick={() => setQuery("")}>
              Clear search
            </Button>
          )}
        </div>
      ) : view === "grid" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((property) => {
            const rent = rentFor(property)
            const size = property.size_sqft || property.square_feet
            return (
              <article
                key={property.id}
                className="group flex flex-col overflow-hidden border-b border-border/60 bg-transparent transition-all duration-200 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-lift"
              >
                <Link href={`/dashboard/properties/${property.id}`} className="block">
                  <div className="relative aspect-[16/10] overflow-hidden bg-muted">
                    {property.cover_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={property.cover_url} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" loading="lazy" />
                    ) : (
                      <span className="grid h-full place-items-center text-muted-foreground">
                        <Building2 className="size-8" strokeWidth={1.5} />
                      </span>
                    )}
                    <div className="absolute left-3 top-3">
                      <StatusPill tone={propertyTone(property.status)} dot className="bg-background/90 backdrop-blur">
                        {property.status || "unknown"}
                      </StatusPill>
                    </div>
                  </div>
                </Link>
                <div className="flex flex-1 flex-col p-4">
                  <Link href={`/dashboard/properties/${property.id}`} className="block">
                    <h3 className="truncate text-[15px] font-semibold tracking-[-0.015em] text-foreground">{property.name}</h3>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                      <MapPin className="size-3 shrink-0" />
                      <span className="truncate">{property.address}</span>
                    </p>
                    {property.ownership_status !== "verified" ? <p className="mt-1 text-[11px] font-medium text-amber-600">Ownership details incomplete</p> : null}
                  </Link>
                  <div className="mt-3 flex items-center gap-3 text-xs text-muted-foreground">
                    {property.bedrooms != null ? (
                      <span className="inline-flex items-center gap-1"><Bed className="size-3" /> {property.bedrooms}</span>
                    ) : null}
                    {property.bathrooms != null ? (
                      <span className="inline-flex items-center gap-1"><Bath className="size-3" /> {property.bathrooms}</span>
                    ) : null}
                    {size ? (
                      <span className="inline-flex items-center gap-1"><Square className="size-3" /> {Number(size).toLocaleString()}</span>
                    ) : null}
                    <span className="ml-auto text-[11px] capitalize">{property.type || property.property_type || "—"}</span>
                  </div>
                  <div className="mt-4 flex items-end justify-between gap-2 border-t border-border/60 pt-3">
                    <div>
                      <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Monthly rent</p>
                      <p className="mt-1 text-[18px] font-semibold leading-none tabular text-foreground">{rent ? formatKenyaCurrency(rent) : "—"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button asChild variant="ghost" size="sm" className="h-8 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground">
                        <Link href={`/dashboard/properties/${property.id}`}>View</Link>
                      </Button>
                      <Button asChild variant="ghost" size="sm" className="h-8 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground">
                        <Link href={`/dashboard/properties/${property.id}/edit`}>Edit</Link>
                      </Button>
                    </div>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="border-b border-border/60 bg-transparent">
          <ul className="divide-y divide-border/60 sm:hidden">
            {filtered.map((property) => {
              const rent = rentFor(property)
              const size = property.size_sqft || property.square_feet
              return (
                <li key={property.id} className="flex items-start gap-3 px-3 py-3">
                  <span className={cn("mt-1 h-8 w-1 shrink-0 rounded-full", property.status === "occupied" ? "bg-success" : property.status === "vacant" || property.status === "available" ? "bg-warning" : property.status === "maintenance" ? "bg-destructive" : "bg-muted")} aria-hidden="true" />
                  {property.cover_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={property.cover_url} alt="" className="size-9 shrink-0 rounded-lg border border-border/70 object-cover" loading="lazy" />
                  ) : (
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                      <Building2 className="size-4" strokeWidth={1.9} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <Link href={`/dashboard/properties/${property.id}`} className="block truncate text-[13.5px] font-medium text-foreground hover:text-primary">
                      {property.name}
                    </Link>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="size-3 shrink-0" />
                      <span className="truncate">{property.address}</span>
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <StatusPill tone={propertyTone(property.status)} dot>{property.status || "unknown"}</StatusPill>
                      <span className="text-[11px] capitalize text-muted-foreground">{property.type || property.property_type || "—"}</span>
                      {property.bedrooms != null ? <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Bed className="size-3" /> {property.bedrooms}</span> : null}
                      {property.bathrooms != null ? <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Bath className="size-3" /> {property.bathrooms}</span> : null}
                      {size ? <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Square className="size-3" /> {Number(size).toLocaleString()}</span> : null}
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-2">
                      <div>
                        <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Monthly rent</p>
                        <p className="mt-0.5 text-[15px] font-semibold tabular text-foreground">{rent ? formatKenyaCurrency(rent) : "—"}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button asChild variant="ghost" size="sm" className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-primary">
                          <Link href={`/dashboard/properties/${property.id}`}>View</Link>
                        </Button>
                        <Button asChild variant="ghost" size="sm" className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-primary">
                          <Link href={`/dashboard/properties/${property.id}/edit`}>Edit</Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="hidden w-full overflow-hidden sm:block">
            <table className="pd-table w-full">
              <thead>
                <tr>
                  <th>Property</th>
                  <th className="hidden md:table-cell">Type</th>
                  <th>Status</th>
                  <th className="hidden lg:table-cell">Layout</th>
                  <th className="text-right">Monthly rent</th>
                  <th className="hidden text-right sm:table-cell">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((property) => {
                  const rent = rentFor(property)
                  const size = property.size_sqft || property.square_feet
                  return (
                    <tr key={property.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <span className={cn("h-8 w-1 shrink-0 rounded-full", property.status === "occupied" ? "bg-success" : property.status === "vacant" || property.status === "available" ? "bg-warning" : property.status === "maintenance" ? "bg-destructive" : "bg-muted")} aria-hidden="true" />
                          {property.cover_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={property.cover_url} alt="" className="size-9 shrink-0 rounded-lg border border-border/70 object-cover sm:size-10" loading="lazy" />
                          ) : (
                            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground sm:size-10">
                              <Building2 className="size-4" strokeWidth={1.9} />
                            </span>
                          )}
                          <div className="min-w-0">
                            <Link href={`/dashboard/properties/${property.id}`} className="block truncate text-[13.5px] font-medium text-foreground hover:text-primary">
                              {property.name}
                            </Link>
                                                          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                                <MapPin className="size-3 shrink-0" />
                                <span className="max-w-[118px] truncate sm:max-w-[210px]">{property.address}</span>
                              </p>
                              {property.ownership_status !== "verified" ? <p className="mt-0.5 text-[11px] font-medium text-amber-600">Ownership details incomplete</p> : null}
                            </div>
                        </div>
                      </td>
                      <td className="hidden md:table-cell">
                        <span className="text-[13px] capitalize text-muted-foreground">{property.type || property.property_type || "—"}</span>
                      </td>
                      <td>
                        <StatusPill tone={propertyTone(property.status)} dot>{property.status || "unknown"}</StatusPill>
                      </td>
                      <td className="hidden lg:table-cell">
                        <div className="flex items-center gap-3 text-xs text-muted-foreground">
                          {property.bedrooms != null ? <span className="inline-flex items-center gap-1"><Bed className="size-3" /> {property.bedrooms}</span> : null}
                          {property.bathrooms != null ? <span className="inline-flex items-center gap-1"><Bath className="size-3" /> {property.bathrooms}</span> : null}
                          {size ? <span className="inline-flex items-center gap-1"><Square className="size-3" /> {Number(size).toLocaleString()}</span> : null}
                        </div>
                      </td>
                      <td className="text-right">
                        <span className="text-[13.5px] font-semibold tabular text-foreground">{rent ? formatKenyaCurrency(rent) : "—"}</span>
                      </td>
                      <td className="hidden text-right sm:table-cell">
                        <div className="flex items-center justify-end gap-1">
                          <Button asChild variant="ghost" size="sm" className="h-8 rounded-lg text-xs text-muted-foreground hover:text-primary">
                            <Link href={`/dashboard/properties/${property.id}`}>View</Link>
                          </Button>
                          <Button asChild variant="ghost" size="sm" className="h-8 rounded-lg text-xs text-muted-foreground hover:text-primary">
                            <Link href={`/dashboard/properties/${property.id}/edit`}>Edit</Link>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}