"use client"

import { useEffect, useMemo, useState, type FormEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { createClient } from "@/lib/supabase/client"

type PropertyOption = { id: string; name: string; address: string | null; city: string | null; county: string | null }
type UnitOption = { id: string; property_id: string; unit_code: string | null; name: string | null; status: string | null }
type ArrangementOption = {
  id: string
  property_id: string
  unit_id: string | null
  company_id: string | null
  agreement_reference: string | null
  service_scope: string | string[] | null
  status: string
}

export default function NewApplicationPage() {
  const router = useRouter()
  const [properties, setProperties] = useState<PropertyOption[]>([])
  const [units, setUnits] = useState<UnitOption[]>([])
  const [arrangements, setArrangements] = useState<ArrangementOption[]>([])
  const [propertyId, setPropertyId] = useState("")
  const [unitId, setUnitId] = useState("")
  const [arrangementId, setArrangementId] = useState("")
  const [moveInDate, setMoveInDate] = useState("")
  const [source, setSource] = useState("staff")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    async function loadOptions() {
      const supabase = createClient()
      const [propertyResult, unitResult, arrangementResult] = await Promise.all([
        supabase.from("properties").select("id,name,address,city,county").order("name"),
        supabase.from("property_units").select("id,property_id,unit_code,name,status").order("unit_code"),
        supabase.from("property_management_arrangements")
          .select("id,property_id,unit_id,company_id,agreement_reference,service_scope,status")
          .eq("status", "active")
          .order("created_at", { ascending: false }),
      ])
      if (!active) return
      const firstError = propertyResult.error || unitResult.error || arrangementResult.error
      if (firstError) setError(firstError.message || "Property options could not be loaded.")
      setProperties(propertyResult.data ?? [])
      setUnits(unitResult.data ?? [])
      setArrangements(arrangementResult.data ?? [])
      setLoading(false)
    }
    void loadOptions()
    return () => { active = false }
  }, [])

  const propertyUnits = useMemo(
    () => units.filter((unit) => unit.property_id === propertyId),
    [units, propertyId],
  )
  const propertyArrangements = useMemo(
    () => arrangements.filter((arrangement) =>
      arrangement.property_id === propertyId &&
      (!arrangement.unit_id || !unitId || arrangement.unit_id === unitId)
    ),
    [arrangements, propertyId, unitId],
  )

  async function createApplication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!propertyId) {
      setError("Choose a property first.")
      return
    }
    setSaving(true)
    setError(null)
    try {
      const response = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          property_id: propertyId,
          unit_id: unitId || null,
          management_arrangement_id: arrangementId || null,
          requested_move_in_date: moveInDate || null,
          source,
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Application draft could not be created.")
      const applicationId = result.application_id || result.id
      if (!applicationId) throw new Error("The application was created but its reference could not be retrieved.")
      router.push(`/dashboard/tenants/applications/${applicationId}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Application draft could not be created.")
    } finally {
      setSaving(false)
    }
  }

  const fieldClass = "mt-1.5 h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
  const labelClass = "text-xs font-semibold text-foreground"

  return (
    <div className="dashboard-page-enter space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="relative flex flex-col gap-4 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">People</p>
            <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[36px]">New application</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              Create a draft application for a property or available unit.
            </p>
          </div>
          <div>
            <Button asChild size="sm" variant="outline" className="rounded-lg border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white">
              <Link href="/dashboard/tenants/applications"><ArrowLeft className="mr-1.5 size-4" />Applications</Link>
            </Button>
          </div>
        </div>
      </section>
      {error ? <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div> : null}
      {loading ? (
        <p role="status" className="py-8 text-sm text-muted-foreground">Loading property options…</p>
      ) : (
        <form onSubmit={createApplication} className="max-w-2xl space-y-6">
          <section className="space-y-4 border-y border-border/70 py-5">
            <h1 className="text-lg font-semibold tracking-tight">New rental application</h1>
            <div>
              <label className={labelClass} htmlFor="application-property">Property</label>
              <select id="application-property" required value={propertyId} onChange={(event) => { setPropertyId(event.target.value); setUnitId(""); setArrangementId("") }} className={fieldClass}>
                <option value="">Choose property</option>
                {properties.map((property) => <option key={property.id} value={property.id}>{property.name}{property.city ? ` · ${property.city}` : ""}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="application-unit">Unit <span className="font-normal text-muted-foreground">(optional)</span></label>
              <select id="application-unit" value={unitId} onChange={(event) => { setUnitId(event.target.value); setArrangementId("") }} disabled={!propertyId} className={fieldClass}>
                <option value="">Property-level application</option>
                {propertyUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.unit_code || unit.name || "Unit"} · {unit.status || "status unknown"}</option>)}
              </select>
            </div>
            {propertyArrangements.length > 0 ? (
              <div>
                <label className={labelClass} htmlFor="application-arrangement">Management arrangement <span className="font-normal text-muted-foreground">(if applicable)</span></label>
                <select id="application-arrangement" value={arrangementId} onChange={(event) => setArrangementId(event.target.value)} className={fieldClass}>
                  <option value="">Use property ownership access</option>
                  {propertyArrangements.map((arrangement) => (
                    <option key={arrangement.id} value={arrangement.id}>
                      {arrangement.agreement_reference || "Management arrangement"}{arrangement.unit_id ? " · Unit-specific" : " · Property-wide"}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-[11px] text-muted-foreground">The selected arrangement must include leasing authority for this property or unit.</p>
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="application-move-in">Requested move-in</label>
                <input id="application-move-in" type="date" value={moveInDate} onChange={(event) => setMoveInDate(event.target.value)} className={fieldClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="application-source">Application source</label>
                <select id="application-source" value={source} onChange={(event) => setSource(event.target.value)} className={fieldClass}>
                  <option value="staff">Staff entry</option>
                  <option value="public_link">Public link</option>
                  <option value="property_listing">Property listing</option>
                  <option value="referral">Referral</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
          </section>
          <div className="flex items-center gap-2">
            <Button type="submit" disabled={saving || !propertyId}><Plus className="size-4" />{saving ? "Creating…" : "Create draft"}</Button>
            <Button asChild type="button" variant="ghost"><Link href="/dashboard/tenants/applications">Cancel</Link></Button>
          </div>
        </form>
      )}
    </div>
  )
}
