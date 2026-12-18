"use client"

import { useEffect, useMemo, useState, type FormEvent } from "react"
import Link from "next/link"
import { Building2, FolderKanban, Loader2, Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { apiFetch } from "@/lib/api/client"

type Property = { id: string; name: string; address?: string; city?: string; county?: string; status?: string }
type PortfolioLink = { id: string; property_id: string; property: Property | Property[] | null }
type Portfolio = {
  id: string
  company_id: string | null
  name: string
  description: string | null
  status: "active" | "archived"
  company: { id: string; name: string } | Array<{ id: string; name: string }> | null
  properties: PortfolioLink[]
}
type Workspace = { id: string; name: string; role: string }

function linkedProperty(value: PortfolioLink["property"]): Property | null {
  return Array.isArray(value) ? value[0] ?? null : value
}

export default function PortfoliosPage() {
  const [portfolios, setPortfolios] = useState<Portfolio[]>([])
  const [properties, setProperties] = useState<Property[]>([])
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [companyId, setCompanyId] = useState("")
  const [propertySelections, setPropertySelections] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    const [portfolioRows, propertyRows, workspaceResult] = await Promise.all([
      apiFetch<Portfolio[]>("/api/portfolios"),
      apiFetch<Property[]>("/api/properties"),
      apiFetch<{ workspaces: Workspace[] }>("/api/company/contexts"),
    ])
    setPortfolios(portfolioRows)
    setProperties(propertyRows)
    setWorkspaces((workspaceResult.workspaces ?? []).filter((workspace) => ["admin", "manager"].includes(workspace.role)))
  }

  useEffect(() => {
    let active = true
    Promise.all([
      apiFetch<Portfolio[]>("/api/portfolios"),
      apiFetch<Property[]>("/api/properties"),
      apiFetch<{ workspaces: Workspace[] }>("/api/company/contexts"),
    ])
      .then(([portfolioRows, propertyRows, workspaceResult]) => {
        if (!active) return
        setPortfolios(portfolioRows)
        setProperties(propertyRows)
        setWorkspaces((workspaceResult.workspaces ?? []).filter((workspace) => ["admin", "manager"].includes(workspace.role)))
      })
      .catch((requestError) => {
        if (active) setError(requestError instanceof Error ? requestError.message : "Could not load portfolios")
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const availableProperties = useMemo(() => properties, [properties])

  async function createPortfolio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await apiFetch("/api/portfolios", {
        method: "POST",
        body: { name, description, company_id: companyId || null },
      })
      setName("")
      setDescription("")
      setCompanyId("")
      await refresh()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not create portfolio")
    } finally {
      setSaving(false)
    }
  }

  async function addProperty(portfolioId: string) {
    const propertyId = propertySelections[portfolioId]
    if (!propertyId) return
    setError(null)
    try {
      await apiFetch(`/api/portfolios/${encodeURIComponent(portfolioId)}/properties`, {
        method: "POST",
        body: { property_id: propertyId },
      })
      setPropertySelections((previous) => ({ ...previous, [portfolioId]: "" }))
      await refresh()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not add property")
    }
  }

  async function toggleArchive(portfolio: Portfolio) {
    setError(null)
    try {
      await apiFetch(`/api/portfolios/${encodeURIComponent(portfolio.id)}`, {
        method: "PATCH",
        body: { status: portfolio.status === "active" ? "archived" : "active" },
      })
      await refresh()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update portfolio status")
    }
  }

  async function removeProperty(portfolioId: string, propertyId: string) {
    setError(null)
    try {
      await apiFetch(`/api/portfolios/${encodeURIComponent(portfolioId)}/properties?property_id=${encodeURIComponent(propertyId)}`, { method: "DELETE" })
      await refresh()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not remove property")
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Property organisation"
        title="Portfolios"
        description="Group properties for reporting and operations without changing their legal ownership or management agreements."
      />

      {error ? <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div> : null}

      <Panel title="Create a portfolio" description="Personal portfolios belong to your workspace. Company portfolios belong to a company workspace.">
        <form onSubmit={createPortfolio} className="grid gap-3 md:grid-cols-[1fr_1.5fr_1fr_auto]">
          <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="Portfolio name" className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
          <input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} placeholder="Description (optional)" className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
          <select value={companyId} onChange={(event) => setCompanyId(event.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
            <option value="">Personal workspace</option>
            {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name} · {workspace.role}</option>)}
          </select>
          <Button type="submit" disabled={saving || !name.trim()}><Plus className="mr-1 size-4" />{saving ? "Creating…" : "Create"}</Button>
        </form>
      </Panel>

      {loading ? <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-14 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading portfolios</div> : portfolios.length === 0 ? (
        <Panel><div className="py-8 text-center"><FolderKanban className="mx-auto size-7 text-muted-foreground" /><p className="mt-3 font-medium">No portfolios yet</p><p className="mt-1 text-sm text-muted-foreground">Create a personal or company portfolio to group properties.</p></div></Panel>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {portfolios.map((portfolio) => {
            const company = Array.isArray(portfolio.company) ? portfolio.company[0] : portfolio.company
            const linkedIds = new Set((portfolio.properties ?? []).map((item) => item.property_id))
            const choices = availableProperties.filter((property) => !linkedIds.has(property.id))
            return (
              <Panel key={portfolio.id} title={portfolio.name} description={portfolio.description || (company?.name ? `Company workspace · ${company.name}` : "Personal workspace")} action={<div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">{portfolio.status}</span><Button type="button" size="sm" variant="ghost" onClick={() => toggleArchive(portfolio)}>{portfolio.status === "active" ? "Archive" : "Restore"}</Button></div>}>
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground"><Building2 className="size-4" />{portfolio.properties?.length ?? 0} properties</div>
                  {portfolio.properties?.length ? <div className="divide-y divide-border rounded-lg border border-border/70">
                    {portfolio.properties.map((item) => {
                      const property = linkedProperty(item.property)
                      return <div key={item.id} className="flex items-center gap-3 p-3">
                        <div className="min-w-0 flex-1">
                          {property ? <Link href={`/dashboard/properties/${property.id}`} className="truncate text-sm font-medium hover:text-primary">{property.name}</Link> : <span className="text-sm text-muted-foreground">Property unavailable</span>}
                          <p className="truncate text-xs text-muted-foreground">{property ? [property.address, property.city, property.county].filter(Boolean).join(", ") : ""}</p>
                        </div>
                        {portfolio.status === "active" ? <button type="button" onClick={() => removeProperty(portfolio.id, item.property_id)} aria-label="Remove property from portfolio" className="rounded-md p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><X className="size-4" /></button> : null}
                      </div>
                    })}
                  </div> : <p className="text-sm text-muted-foreground">No properties have been added to this portfolio.</p>}
                  {portfolio.status === "active" ? <div className="flex gap-2">
                    <select value={propertySelections[portfolio.id] ?? ""} onChange={(event) => setPropertySelections((previous) => ({ ...previous, [portfolio.id]: event.target.value }))} className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm">
                      <option value="">Add an accessible property…</option>
                      {choices.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
                    </select>
                    <Button type="button" variant="outline" disabled={!propertySelections[portfolio.id]} onClick={() => addProperty(portfolio.id)}>Add property</Button>
                  </div> : <p className="text-xs text-muted-foreground">Archived portfolios are read-only. Restore to change their property links.</p>}
                </div>
              </Panel>
            )
          })}
        </div>
      )}
    </div>
  )
}
