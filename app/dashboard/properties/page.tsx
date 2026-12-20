"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Bath, Bed, Building2, Grid2x2, List, MapPin, Plus, Search, Square } from "lucide-react"
import { Button } from "@/components/ui/button"
import { StatusPill, statusTone } from "@/components/dashboard/status-pill"
import { SearchInput } from "@/components/search-input"
import { formatKenyaCurrency } from "@/lib/utils"
import { createClient } from "@/lib/supabase/client"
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
  const [view, setView] = useState<ViewMode>("grid")

  useEffect(() => {
    const fetchProperties = async () => {
      try {
        const supabase = createClient()
        const { data, error } = await supabase
          .from("properties")
          .select("*, property_photos(file_url, is_cover, display_order)")
          .order("created_at", { ascending: false })

        if (error) throw error
        const withCover = (data || []).map((p: any) => {
          const photos = (p.property_photos || []) as any[]
          const cover = photos.find((ph) => ph.is_cover) || photos.sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))[0]
          return { ...p, cover_url: cover?.file_url || null }
        })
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
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-1/2 opacity-[0.07] lg:block">
          <div className="h-full w-full bg-[linear-gradient(to_right,#fff_1px,transparent_1px),linear-gradient(to_bottom,#fff_1px,transparent_1px)] bg-[size:44px_44px]" />
        </div>
        <div className="relative flex flex-col gap-6 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">Portfolio</p>
            <h1 className="mt-2 text-[32px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[40px]">Properties</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              Every rental property you manage — location, status and rent in one place.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <Button asChild size="sm" className="rounded-lg bg-white text-[#0a0a0a] hover:bg-white/90">
                <Link href="/dashboard/properties/new">
                  <Plus className="mr-1.5 size-4" /> Add property
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="rounded-lg border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white">
                <Link href="/dashboard/properties/map">
                  <MapPin className="mr-1.5 size-4" /> View map
                </Link>
              </Button>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-4 lg:min-w-[460px]">
            {[
              { label: "Properties", value: loading ? "—" : total },
              { label: "Occupied", value: loading ? "—" : occupied },
              { label: "Vacant", value: loading ? "—" : available },
              { label: "Rent roll", value: loading ? "—" : formatKenyaCurrency(rentRoll) },
            ].map((metric) => (
              <div key={metric.label} className="bg-[#0a0a0a] px-4 py-3.5">
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/50">{metric.label}</dt>
                <dd className="mt-1.5 text-[20px] font-semibold leading-none tabular text-white">{metric.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput value={query} onChange={setQuery} placeholder="Search name, address, city or type…" className="w-full sm:w-[320px]" />
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{filtered.length} shown</span>
          <div className="inline-flex items-center rounded-lg border border-border/70 bg-muted/40 p-0.5" role="group" aria-label="View mode">
            <button
              type="button"
              aria-pressed={view === "grid"}
              onClick={() => setView("grid")}
              className={cn("grid size-8 place-items-center rounded-md transition-colors", view === "grid" ? "bg-[#0a0a0a] text-white" : "text-muted-foreground hover:text-foreground")}
            >
              <Grid2x2 className="size-4" />
            </button>
            <button
              type="button"
              aria-pressed={view === "list"}
              onClick={() => setView("list")}
              className={cn("grid size-8 place-items-center rounded-md transition-colors", view === "list" ? "bg-[#0a0a0a] text-white" : "text-muted-foreground hover:text-foreground")}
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
              <div key={index} className="overflow-hidden rounded-2xl border border-border/70 bg-card">
                <div className="aspect-[16/10] animate-pulse bg-muted" />
                <div className="space-y-2 p-4">
                  <div className="h-3 w-2/3 animate-pulse rounded-full bg-muted" />
                  <div className="h-2.5 w-1/2 animate-pulse rounded-full bg-muted/70" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border/70 bg-card">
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
        <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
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
            <Button variant="outline" size="sm" className="mt-4 rounded-lg bg-card" onClick={() => setQuery("")}>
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
                className="group flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-lift"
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
                      <StatusPill tone={propertyTone(property.status)} dot className="bg-card/90 backdrop-blur">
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
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card">
          <div className="overflow-x-auto">
            <table className="pd-table">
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